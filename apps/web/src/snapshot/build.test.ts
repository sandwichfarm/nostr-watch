import { mkdtempSync, readFileSync, existsSync, copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { buildSnapshot, defaultPaths, type BuildSnapshotOptions } from './build.ts'
import { ApiError, fetchApiMonitors, fetchApiRelays } from './api.ts'
import type { Nip66Sample } from './fixture.ts'
import type { FetchResult } from './nip66/fetch.ts'
import { NOSTRWATCH_MONITORS } from './monitors.ts'
import { SnapshotError, type RawEvent } from './schema.ts'
import { getSnapshot, resetSnapshotCache } from '../data/snapshot.ts'

const FIXTURE = new URL('../../fixtures/snapshot.fixture.json', import.meta.url)
const read = (p: string) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'))
// recorded: the NIP-66 sample (fixtures:record) and the API's free /monitors answer (2026-12-18)
const sample = read('../../fixtures/nip66.sample.json') as Nip66Sample
const apiMonitors = read('../../fixtures/api/monitors.json')
// rstate's /relays/detailed shape (the live route answers 402; see the file's _note)
const apiRelays = read('../../fixtures/api/relays-detailed.json')
const NOW_MS = Math.max(...sample.events.filter((e) => e.kind === 30166).map((e) => e.created_at)) * 1000
const NW = Object.keys(NOSTRWATCH_MONITORS)

const nip66Ok = async (): Promise<FetchResult> => ({
  events: sample.events as RawEvent[],
  degraded: [],
  relays: [{ url: 'wss://a.example', method: 'req', events: 1, complete: true }],
  historyRelays: [],
  counts: { monitorsValid: 8 },
})

/** A fake fetch answering like the API: free /monitors, and the relay routes as given. */
function apiFetch(relays: 'ok' | 402 | 'bad' | 'partial') {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    if (url.includes('/monitors')) return json(url.includes('offset=0') ? apiMonitors : { monitors: [] })
    if (relays === 402) return json({ error: 'Payment Required' }, 402)
    if (relays === 'bad') return json({ relays: [{ nope: 1 }], total: 1 })
    if (url.includes('/relays/detailed'))
      return json(relays === 'partial' ? { ...apiRelays, total: 999 } : apiRelays)
    if (init?.method === 'POST' && url.endsWith('/relays/online'))
      return json({ relays: ['wss://relay.damus.io/'] })
    if (init?.method === 'POST' && url.endsWith('/relays/offline'))
      return json({ relays: ['ws://abcdefghij.onion'] })
    return json({}, 404)
  })
}

function setup(over: Partial<BuildSnapshotOptions> = {}, api: Parameters<typeof apiFetch>[0] = 402) {
  const root = mkdtempSync(join(tmpdir(), 'nw-snap-'))
  mkdirSync(join(root, 'fixtures'))
  copyFileSync(FIXTURE, join(root, 'fixtures/snapshot.fixture.json'))
  const paths = defaultPaths(root)
  const log = vi.fn()
  const f = apiFetch(api)
  const opts: BuildSnapshotOptions = {
    mode: 'auto',
    lastGood: true,
    strict: false,
    paths,
    nip66: {
      seeds: ['wss://a.example'],
      indexers: [],
      multiplier: 1.1,
      maxSyncRelays: 4,
      relayTimeoutMs: 1000,
      timeoutMs: 5000,
      concurrency: 2,
      monitors: NW,
    },
    api: { base: 'https://api.example/v2', timeoutMs: 1000 },
    aggregate: { monitors: NW, named: NOSTRWATCH_MONITORS, multiplier: 1.1 },
    fetchNip66: vi.fn(nip66Ok),
    fetchApi: {
      relays: (o) => fetchApiRelays({ ...o, fetch: f as never }),
      monitors: (o) => fetchApiMonitors({ ...o, fetch: f as never }),
    },
    now: () => NOW_MS,
    log,
    ...over,
  }
  return { root, paths, opts, log, apiFetch: f }
}

describe('buildSnapshot modes', () => {
  it('fixture mode (test profile) reads only the committed fixture, labelled fixture', async () => {
    const { opts, paths } = setup({ mode: 'fixture' })
    const r = await buildSnapshot(opts)
    expect(r.source).toBe('fixture')
    expect(r.snapshot.meta).toMatchObject({ source: 'fixture', mode: 'fixture' })
    expect(opts.fetchNip66).not.toHaveBeenCalled()
    // the cache is left alone: a live snapshot survives a test build, and no fixture is left for production
    expect(existsSync(paths.out)).toBe(false)
    expect(existsSync(paths.lastGood)).toBe(false)
  })

  it('auto: the API answers 402 → falls back to NIP-66, never pays, records why', async () => {
    const { opts, paths, apiFetch: f } = setup()
    const r = await buildSnapshot(opts)
    expect(r.attempts.map((a) => [a.source, a.ok])).toEqual([
      ['api', false],
      ['nip66', true],
    ])
    expect(r.attempts[0]!.reason).toMatch(/402 payment required/)
    expect(r.snapshot.meta).toMatchObject({ source: 'nip66', mode: 'nip66' })
    expect(r.snapshot.meta.degraded.join(' ')).toMatch(/api: .*402/)
    expect(r.snapshot.meta.provenance?.state?.source).toBe('nip66')
    expect(r.snapshot.meta.provenance?.historyApi).toMatchObject({
      source: 'none',
      note: 'not offered by rstate',
    })
    for (const [, init] of f.mock.calls)
      expect(JSON.stringify(init?.headers ?? {})).not.toMatch(/L402|Cashu/i)
    expect(readFileSync(paths.lastGood, 'utf8')).toBe(readFileSync(paths.out, 'utf8'))
  })

  it('auto: a schema mismatch or a partial relay list also falls through to NIP-66', async () => {
    for (const mode of ['bad', 'partial'] as const) {
      const { opts } = setup({}, mode)
      const r = await buildSnapshot(opts)
      expect(r.source).toBe('nip66')
      expect(r.attempts[0]!.reason).toMatch(mode === 'bad' ? /schema mismatch/ : /partial relay list/)
    }
  })

  it('auto: the API answering in full produces an API snapshot with its own states', async () => {
    const { opts } = setup({}, 'ok')
    const r = await buildSnapshot(opts)
    expect(r.source).toBe('api')
    expect(r.snapshot.meta).toMatchObject({ source: 'rest', mode: 'api' })
    const by = Object.fromEntries(r.snapshot.relays.map((x) => [x.url, x.state]))
    expect(by).toMatchObject({
      'wss://relay.damus.io/': 'online',
      'ws://abcdefghij.onion/': 'stale',
      'wss://gone.example/': 'offline',
    })
    const damus = r.snapshot.relays.find((x) => x.url === 'wss://relay.damus.io/')!
    expect(damus).toMatchObject({
      network: 'clearnet',
      cc: 'US',
      nips: [1, 11, 42],
      rtt: { open: 120, read: 210 },
    })
    expect(damus.software.family).toBe('strfry')
    expect(r.snapshot.network.byNetwork).toMatchObject({ tor: { relays: 1, online: 0 } })
  })

  it('an API snapshot carries the per-monitor reports, details and operators the API has none of', async () => {
    const { opts } = setup({}, 'ok')
    const api = (await buildSnapshot(opts)).snapshot
    const nip66 = (await buildSnapshot(setup({ mode: 'nip66' }).opts)).snapshot
    const reported = nip66.relays.filter((x) => x.observations.length)
    expect(reported.length).toBeGreaterThan(0)
    for (const n of reported) {
      const a = api.relays.find((x) => x.url === n.url)!
      expect(a.observations).toEqual(n.observations)
      expect(a).toMatchObject({ seenBy: n.seenBy, name: n.name, operator: n.operator, isp: n.isp })
    }
    expect(api.operators).toEqual(nip66.operators)
    expect(api.monitors).toEqual(nip66.monitors)
    expect(api.network.relays).toBe(api.relays.length)
  })

  it('an API snapshot without any reports over NIP-66 is still built, and says so', async () => {
    const none = async () => ({ ...(await nip66Ok()), events: [] })
    const { opts } = setup({ fetchNip66: vi.fn(none) }, 'ok')
    const r = await buildSnapshot(opts)
    expect(r.source).toBe('api')
    expect(r.snapshot.relays).toHaveLength(3)
    expect(r.snapshot.monitors).toHaveLength(apiMonitors.monitors.length)
    expect(r.snapshot.meta.degraded.join()).toContain('no monitor reports')
  })

  it('forced api does not fall back to NIP-66; the build fails loudly without last-good', async () => {
    const { opts } = setup({ mode: 'api', lastGood: false })
    await expect(buildSnapshot(opts)).rejects.toThrow(SnapshotError)
    expect(opts.fetchNip66).not.toHaveBeenCalled()
  })

  it('forced nip66 never calls the API', async () => {
    const { opts, apiFetch: f } = setup({ mode: 'nip66' })
    const r = await buildSnapshot(opts)
    expect(r.source).toBe('nip66')
    expect(f).not.toHaveBeenCalled()
  })

  it('both modes failing: the last good snapshot, labelled last-good with the mode that made it', async () => {
    const { opts, paths } = setup()
    await buildSnapshot(opts) // writes last-good (nip66)
    const failing = setup({ paths, fetchNip66: vi.fn(async () => Promise.reject(new Error('offline'))) })
    const r = await buildSnapshot(failing.opts)
    expect(r.source).toBe('last-good')
    expect(r.snapshot.meta.source).toBe('last-good')
    expect(r.snapshot.meta.mode).toBe('nip66')
    expect(r.snapshot.meta.provenance?.state).toMatchObject({ source: 'last-good' })
    expect(r.snapshot.meta.provenance?.state?.note).toMatch(/last good nip66 snapshot from/)
    expect(failing.log).toHaveBeenCalledWith(expect.stringMatching(/WARNING/))
  })

  it('both modes failing and no last-good: fails, and never falls back to the test fixture', async () => {
    const { opts, paths } = setup({ fetchNip66: vi.fn(async () => Promise.reject(new Error('offline'))) })
    await expect(buildSnapshot(opts)).rejects.toThrow(/no snapshot source succeeded.*no last-good/)
    expect(existsSync(paths.out)).toBe(false)
  })

  it('nip66 without reports or announcements fails over', async () => {
    const empty = vi.fn(async () => ({ ...(await nip66Ok()), events: [] }))
    const { opts } = setup({ mode: 'nip66', lastGood: false, fetchNip66: empty })
    await expect(buildSnapshot(opts)).rejects.toThrow(/no 10166/)
  })

  it('strict mode refuses a degraded NIP-66 result', async () => {
    const partial = vi.fn(async () => ({ ...(await nip66Ok()), degraded: ['wss://x: timeout'] }))
    const { opts } = setup({ mode: 'nip66', strict: true, lastGood: false, fetchNip66: partial })
    await expect(buildSnapshot(opts)).rejects.toThrow(/strict: degraded/)
    const lax = setup({ mode: 'nip66', fetchNip66: partial })
    expect((await buildSnapshot(lax.opts)).snapshot.meta.degraded).toContain('wss://x: timeout')
  })

  it('API history failing leaves history empty and labelled, never failing the API snapshot', async () => {
    const { opts } = setup({ fetchNip66: vi.fn(async () => Promise.reject(new Error('no relays'))) }, 'ok')
    const r = await buildSnapshot(opts)
    expect(r.source).toBe('api')
    expect(r.snapshot.meta.provenance?.history).toMatchObject({ source: 'none' })
    expect(r.snapshot.meta.provenance?.history?.note).toMatch(/no relays/)
  })
})

describe('ApiError', () => {
  it('carries its failure kind', () => {
    expect(new ApiError('x', 'payment').kind).toBe('payment')
  })
})

describe('data/snapshot', () => {
  it('reads .cache/snapshot.json and memoises it', async () => {
    const { root, opts } = setup({ mode: 'nip66' })
    await buildSnapshot(opts)
    resetSnapshotCache()
    const a = getSnapshot(root, {})
    expect(a.meta.source).toBe('nip66')
    expect(getSnapshot(root, {})).toBe(a)
    resetSnapshotCache()
  })
  it('fails loudly without a build snapshot, outside the test profile', () => {
    const { root } = setup()
    resetSnapshotCache()
    expect(() => getSnapshot(root, {})).toThrow(/no build snapshot/)
    resetSnapshotCache()
  })
  it('the test profile reads the committed fixture', () => {
    const { root } = setup()
    resetSnapshotCache()
    expect(getSnapshot(root, { NW_PROFILE: 'test' }).meta.source).toBe('fixture')
    resetSnapshotCache()
  })
  it('a fixture left in the cache is refused outside the test profile', () => {
    const { root } = setup()
    mkdirSync(join(root, '.cache'))
    copyFileSync(join(root, 'fixtures/snapshot.fixture.json'), join(root, '.cache/snapshot.json'))
    resetSnapshotCache()
    expect(() => getSnapshot(root, {})).toThrow(/holds the test fixture/)
    resetSnapshotCache()
  })
  it('a corrupt cache fails loudly instead of falling back', () => {
    const { root } = setup()
    mkdirSync(join(root, '.cache'))
    writeFileSync(join(root, '.cache/snapshot.json'), '{"snapshotVersion":9}')
    resetSnapshotCache()
    expect(() => getSnapshot(root, {})).toThrow(/invalid snapshot/)
    resetSnapshotCache()
  })
})
