// From apps/web with a fresh production build, OpenSSL and Playwright Chromium installed:
// RUNS=3 node scripts/bench-local-probes.mjs > trials.jsonl
// Pass one or more of quick, typical, slow or stalled to run a subset.
// Worker cases time TLS, worker startup, scheduling and reads. Pass rendered to include
// the full UI, from approving Exhaustive to the last displayed result. All relays are local.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { Console } from 'node:console'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from '@playwright/test'
import { build } from 'esbuild'
import { WebSocketServer } from 'ws'
import { staticHandler } from './static-server.mjs'

const runs = Number(process.env.RUNS ?? 3)
assert(Number.isSafeInteger(runs) && runs > 0)
const dir = 'dist/_astro'
const assets = readdirSync(dir).filter((name) => /^local-probe\.worker-.*\.js$/.test(name))
assert.equal(assets.length, 1, 'Run pnpm build first')
const worker = readFileSync(join(dir, assets[0]))
const pool = await build({
  entryPoints: ['src/local/pool.ts'],
  bundle: true,
  format: 'esm',
  minify: true,
  write: false,
})

function certificate() {
  const tmp = mkdtempSync(join(tmpdir(), 'probes-'))
  try {
    const args = ['req', '-newkey', 'rsa:2048', '-nodes', '-x509', '-days', '1']
    const output = ['-subj', '/CN=*.probe-bench.example', '-keyout', 'key', '-out', 'cert']
    execFileSync('openssl', [...args, ...output], { cwd: tmp, stdio: 'ignore' })
    return { key: readFileSync(join(tmp, 'key')), cert: readFileSync(join(tmp, 'cert')) }
  } finally {
    rmSync(tmp, { recursive: true })
  }
}

// Synthetic upgrade delays in ms, on top of the loopback TLS handshake.
const upgradeDelay = { quick: 0, typical: 35, slow: 130, stalled: 35 }
function fixture(path) {
  const [, mode, index] = path.split('/')
  const i = Number(index)
  // 6.25% hang during the upgrade, another 6.25% connect but never reply.
  if (mode === 'stalled' && i % 8 === 0) return { hang: i % 16 === 0, outcome: 'timeout', events: null }
  const restricted = i % 13 === 0
  return {
    outcome: restricted ? 'restricted' : 'online',
    events: restricted || i % 7 === 0 ? null : 357,
    delay: i % 11 === 0 ? 350 : 40 + ((i * 37) % 100),
  }
}

const serve = staticHandler('dist')
const tls = certificate()
const server = createServer(tls, (req, res) => {
  if (req.url === '/') return res.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html>')
  if (req.url !== '/worker.js' && req.url !== '/pool.js') return serve(req, res)
  res
    .writeHead(200, { 'Content-Type': 'text/javascript' })
    .end(req.url === '/pool.js' ? pool.outputFiles[0].contents : worker)
})
// Distinct loopback ports avoid serializing every TLS handshake on the same endpoint.
const relays = Array.from({ length: 192 }, () => createServer(tls))
const wss = new WebSocketServer({ noServer: true })
const requests = []
for (const relay of relays) {
  relay.on('upgrade', (req, socket, head) => {
    const { hang, outcome, events, delay } = fixture(req.url)
    const frames = []
    requests.push({ path: req.url, hang, frames })
    if (hang) return socket.on('error', () => socket.destroy()).setTimeout(8000, () => socket.destroy())
    function respond(ws) {
      ws.on('message', (raw) => {
        const [op, id] = JSON.parse(raw.toString())
        frames.push(op)
        if (outcome === 'timeout') return
        const send = (frame) => setTimeout(() => ws.send(JSON.stringify(frame)), delay)
        if (op === 'REQ')
          send(outcome === 'restricted' ? ['CLOSED', id, 'auth-required: read'] : ['EOSE', id])
        if (op === 'COUNT' && events !== null) send(['COUNT', id, { count: events }])
      })
    }
    const connect = () => wss.handleUpgrade(req, socket, head, respond)
    const ms = upgradeDelay[req.url.split('/')[1]]
    if (ms) setTimeout(connect, ms)
    else connect()
  })
}

// Load the production Local tests page on our loopback origin. The catalog repeats
// every address twice. The browser has to choose a single target for each pair.
async function renderedSweep(page, origin, urls) {
  const data = urls.map((url) => ({ url, host: new URL(url).host, state: 'online' }))
  await page.route(`${origin}/relays/data.json`, (route) =>
    route.fulfill({ json: { data: [...data, ...data] } }),
  )
  await page.addInitScript(() => localStorage.setItem('nw.prefs.v1', JSON.stringify({ 'table.live': false })))
  await page.goto(`${origin}/monitors/local/?motion=off`)
  await page.getByText(`${urls.length.toLocaleString('en-US')} public relays`).waitFor()
  const menu = page.locator('[data-probe-menu]')
  await menu.locator('.probe-switch').click()
  await menu.getByRole('button', { name: 'exhaustive', exact: true }).click()
  const allow = page.getByRole('button', { name: 'allow local probes' })
  await allow.waitFor()
  assert.equal(requests.length, 0, 'connection before consent')
  assert.ok(!page.workers().some((w) => w.url().includes('local-probe.worker')), 'worker before consent')

  // Include the final UI update. Sampling on animation frames avoids a round trip
  // through Playwright for every change and measures how long the page goes between frames.
  return allow.evaluate((button, count) => {
    const [checked, reachable] = document.querySelectorAll('.vitals .px-kpi')
    const value = (node) => Number(node.textContent.replace(/\D/g, ''))
    const start = performance.now()
    let first = 0
    let last = start
    let maxFrame = 0
    button.click()
    return new Promise((resolve, reject) => {
      function frame() {
        const now = performance.now()
        const ms = Math.round(now - start)
        maxFrame = Math.max(maxFrame, Math.round(now - last))
        last = now
        const done = value(checked)
        if (done && !first) first = ms
        if (done === count) {
          if (value(reachable) !== count) return reject(new Error('Missing loopback replies'))
          return resolve({ ms, first, maxFrame, perSecond: Math.round((count * 1000) / ms) })
        }
        if (ms > 60_000) return reject(new Error(`Only ${done}/${count} checks completed`))
        requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    })
  }, urls.length)
}

async function measure({ urls, threads, cap, opening }) {
  const { ProbePool, LIMITS } = await import('/pool.js')
  // Exercise the production presets directly when the case matches one.
  const pace = ['fallback', 'exhaustive'].find((name) => {
    const limits = LIMITS[name]
    return limits.workers === threads && limits.sockets === cap / threads && limits.opening === opening
  })
  const results = []
  const start = performance.now()
  let last = start
  let drift = 0
  const timer = setInterval(() => {
    const now = performance.now()
    drift = Math.max(drift, now - last - 16)
    last = now
  }, 16)
  await new Promise((resolve, reject) => {
    const pool = new ProbePool(
      () => new Worker('/worker.js', { type: 'module' }),
      (probe) => {
        results.push({ ...probe, ms: Math.round(performance.now() - start) })
        if (results.length === urls.length) resolve()
      },
      () => reject(new Error('Probe worker failed')),
      pace ?? 'exhaustive',
      pace ? undefined : { workers: threads, sockets: cap / threads, opening },
    )
    pool.enqueue([...urls, ...urls])
    if (pool.active !== opening || pool.pending !== urls.length)
      reject(new Error('Unexpected pool limits or deduplication'))
  })
  clearInterval(timer)
  return { results, lag: Math.round(drift) }
}

// Each case gives the worker count, total sockets and pending handshake limit.
const matrix = {
  quick: [
    [2, 8, 8],
    [2, 16, 8],
    [4, 24, 24],
    [4, 24, 8],
    [4, 32, 8],
    [4, 48, 8],
    [2, 48, 8],
    [1, 64, 8],
    [2, 64, 8],
    [4, 64, 8],
    [8, 64, 8],
    [4, 96, 8],
  ],
  typical: [
    [4, 24, 24],
    [2, 16, 8],
    [4, 48, 6],
    [4, 48, 8],
    [4, 48, 10],
    [2, 48, 8],
    [2, 64, 8],
  ],
  slow: [
    [4, 24, 24],
    [4, 48, 8],
    [2, 64, 8],
  ],
  stalled: [
    [4, 24, 24],
    [4, 48, 8],
    [2, 64, 8],
  ],
}
const selected = process.argv.slice(2)
const cases = (selected.length ? selected : Object.keys(matrix)).flatMap((mode) => {
  if (mode === 'rendered') return [{ mode }]
  assert(Object.hasOwn(matrix, mode), 'Choose quick, typical, slow, stalled or rendered')
  return matrix[mode].map(([threads, cap, opening]) => ({ mode, threads, cap, opening }))
})
const browser = await chromium.launch({
  args: [
    '--no-proxy-server',
    '--host-resolver-rules=MAP *.probe-bench.example 127.0.0.1,MAP * ~NOTFOUND,EXCLUDE 127.0.0.1',
    '--ignore-certificate-errors',
  ],
})
try {
  await Promise.all(
    [server, ...relays].map(
      (s) => new Promise((resolve, reject) => s.once('error', reject).listen(0, '127.0.0.1', resolve)),
    ),
  )
  console.error('Chromium', browser.version(), assets[0])
  async function trial(config) {
    const { mode } = config
    const rendered = mode === 'rendered'
    const count = rendered ? 1796 : mode === 'stalled' ? 96 : relays.length
    const origin = 'https://127.0.0.1:' + server.address().port
    const page = await browser.newPage({ ignoreHTTPSErrors: true, serviceWorkers: 'block' })
    const profile = rendered ? 'typical' : mode
    const urls = Array.from({ length: count }, (_, i) => {
      const port = relays[i % relays.length].address().port
      return `wss://r${i}.probe-bench.example:${port}/${profile}/${i}`
    })
    requests.length = 0
    if (!rendered) await page.goto(origin)
    const result = rendered
      ? await renderedSweep(page, origin, urls)
      : await page.evaluate(measure, { urls, ...config })
    await page.close()
    assert.equal(requests.length, count)
    for (const { hang, frames } of requests) {
      if (hang) assert.equal(frames.length, 0)
      else assert.match(frames.join(','), /^REQ,COUNT(,CLOSE)?$/)
    }
    if (rendered) {
      assert.deepEqual(
        new Set(requests.map((r) => r.path)),
        new Set(urls.map((url) => new URL(url).pathname)),
      )
      console.log(JSON.stringify({ mode, count, ...result }))
      return result
    }
    const { results, lag } = result
    assert.deepEqual(new Set(results.map((r) => r.url)), new Set(urls))
    for (const probe of results) {
      const expected = fixture(new URL(probe.url).pathname)
      assert.equal(probe.outcome, expected.outcome, probe.url)
      assert.equal(probe.events, expected.events, probe.url)
      assert.equal(probe.open === null, !!expected.hang, probe.url)
    }
    const p95 = (values) => values.sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1]
    const ms = results.at(-1).ms
    // first and p95 include queue time. open95 measures successful handshakes only.
    const stats = {
      ms,
      perSecond: Math.round((1000 * count) / ms),
      first: results[0].ms,
      p95: p95(results.map((r) => r.ms)),
      open95: p95(results.map((r) => r.open).filter(Number.isFinite)),
      lag,
    }
    console.log(JSON.stringify({ ...config, count, ...stats }))
    return stats
  }
  const trials = new Map(cases.map((c) => [c, []]))
  for (let round = 0; round < runs; round++) {
    for (const config of cases) trials.get(config).push(await trial(config))
    cases.push(...cases.splice(0, 3))
  }
  console.error(
    'Medians in ms, perSecond in relays/s, lag is max 16 ms interval drift, maxFrame is the largest frame gap',
  )
  const medians = [...trials].map(([config, rows]) => {
    const stats = { ...config }
    for (const key of Object.keys(rows[0])) {
      const values = rows.map((r) => r[key]).sort((a, b) => a - b)
      stats[key] = (values[Math.floor((runs - 1) / 2)] + values[Math.floor(runs / 2)]) / 2
    }
    return stats
  })
  new Console(process.stderr).table(medians)
} finally {
  await browser.close()
  for (const client of wss.clients) client.terminate()
  wss.close()
  for (const relay of relays) relay.close()
  server.close()
}
