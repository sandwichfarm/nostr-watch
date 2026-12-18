// From apps/web with a fresh production build, OpenSSL and Playwright Chromium installed:
// RUNS=3 node scripts/bench-local-probes.mjs > trials.jsonl
// Pass one or more of quick, typical, slow or stalled to run a subset.
// Times TLS, worker startup, scheduling and reads. No public relays or app rendering.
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

const tls = certificate()
const server = createServer(tls, (req, res) => {
  if (req.url === '/') return res.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html>')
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
    requests.push({ hang, frames })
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
  assert(Object.hasOwn(matrix, mode), 'Choose quick, typical, slow or stalled')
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
    const count = mode === 'stalled' ? 96 : relays.length
    const page = await browser.newPage({ ignoreHTTPSErrors: true })
    await page.goto('https://127.0.0.1:' + server.address().port)
    const urls = Array.from(
      { length: count },
      (_, i) => 'wss://r' + i + '.probe-bench.example:' + relays[i].address().port + '/' + mode + '/' + i,
    )
    requests.length = 0
    const { results, lag } = await page.evaluate(measure, { urls, ...config })
    await page.close()
    assert.equal(requests.length, count)
    for (const { hang, frames } of requests) {
      if (hang) assert.equal(frames.length, 0)
      else assert.match(frames.join(','), /^REQ,COUNT(,CLOSE)?$/)
    }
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
  console.error('Medians in ms, perSecond in relays/s, lag is max 16 ms interval drift')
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
