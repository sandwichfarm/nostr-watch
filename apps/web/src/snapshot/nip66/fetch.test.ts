import { describe, expect, it } from 'vitest'
import type { RawEvent } from '../schema.ts'
import { CHANGE_RANGE_S } from '../changes.ts'
import { collect, pageReq, pooled } from './collect.ts'
import { fakeIo, type FakeRelay } from './fake-io.ts'
import { fetchNip66, normUrl, reachable, RANGE, type FetchOptions } from './fetch.ts'

const NW1 = '1'.repeat(64)
const NW2 = '2'.repeat(64)
const OTHER = '3'.repeat(64)
const NOFREQ = '4'.repeat(64)
const NOW = 1_700_000_000
let n = 0
const ev = (pubkey: string, kind: number, at: number, tags: string[][] = [], content = ''): RawEvent => ({
  id: (n++).toString(16).padStart(64, '0'),
  pubkey,
  created_at: at,
  kind,
  tags,
  content,
  sig: 'sig',
})
const announce = (pk: string, freq?: string) => ev(pk, 10166, NOW - 999, freq ? [['frequency', freq]] : [])
const report = (pk: string, url: string, at: number) =>
  ev(pk, 30166, at, [
    ['d', url],
    ['rtt-open', '100'],
  ])
const outbox = (pk: string, urls: string[]) =>
  ev(
    pk,
    10002,
    NOW - 500,
    urls.map((u) => ['r', u]),
  )

describe('helpers', () => {
  it('reachable: ws(s) on routable hosts only', () => {
    expect(reachable('wss://relay.example')).toBe(true)
    expect(reachable('ws://abc.onion')).toBe(false)
    expect(reachable('wss://x.i2p')).toBe(false)
    expect(reachable('wss://x.fips')).toBe(false)
    expect(reachable('wss://127.0.0.1:7777')).toBe(false)
    expect(reachable('https://x.example')).toBe(false)
    expect(reachable('not a url')).toBe(false)
  })
  it('normUrl lowercases the host and drops trailing slashes', () => {
    expect(normUrl('wss://A.Example/')).toBe('wss://a.example')
    expect(normUrl('wss://a.example/path//')).toBe('wss://a.example/path')
    expect(normUrl('::')).toBeNull()
  })
  it('pooled keeps order and bounds concurrency', async () => {
    let live = 0
    let peak = 0
    const out = await pooled([1, 2, 3, 4, 5], 2, async (x) => {
      live++
      peak = Math.max(peak, live)
      await new Promise((r) => setTimeout(r, 1))
      live--
      return x * 2
    })
    expect(out).toEqual([2, 4, 6, 8, 10])
    expect(peak).toBe(2)
  })
})

describe('pageReq (REQ paging)', () => {
  const many = Array.from({ length: 23 }, (_, i) => report(NW1, `wss://r${i}.example`, NOW - i * 10))
  it('pages with an inclusive until and stops on no new ids, tolerating a clamped limit', async () => {
    const { io, calls } = fakeIo({ x: { events: many, maxLimit: 5 } })
    const r = await pageReq(
      io,
      'x',
      { kinds: [30166], authors: [NW1] },
      { timeoutMs: 1000, pageSize: 500, untilS: NOW + 600 },
    )
    expect(r.events).toHaveLength(23)
    expect(r.complete).toBe(true)
    expect(calls.length).toBeGreaterThan(5)
  })
  it('splits a same-second burst larger than a page by author', async () => {
    const burst = [
      ...Array.from({ length: 4 }, (_, i) => report(NW1, `wss://b${i}.example`, NOW)),
      ...Array.from({ length: 4 }, (_, i) => report(NW2, `wss://c${i}.example`, NOW)),
      report(NW1, 'wss://older.example', NOW - 50),
    ]
    const { io } = fakeIo({ x: { events: burst, maxLimit: 5 } })
    const r = await pageReq(
      io,
      'x',
      { kinds: [30166], authors: [NW1, NW2] },
      { timeoutMs: 1000, untilS: NOW + 600 },
    )
    expect(r.events).toHaveLength(9)
    // one author alone over a page in one second can't be split further: it is reported, not hidden
    const tight = fakeIo({ x: { events: burst, maxLimit: 3 } })
    const t = await pageReq(
      tight.io,
      'x',
      { kinds: [30166], authors: [NW1, NW2] },
      { timeoutMs: 1000, untilS: NOW + 600 },
    )
    expect(t.notes.join()).toMatch(/full page/)
  })
  it('reports a relay that fails', async () => {
    const { io } = fakeIo({ x: { events: [], down: true } })
    const r = await pageReq(io, 'x', { kinds: [30166] }, { timeoutMs: 1000 })
    expect(r.complete).toBe(false)
    expect(r.notes.join()).toMatch(/connection failed/)
  })
  it('stops at the since bound and the page cap', async () => {
    const { io } = fakeIo({ x: { events: many, maxLimit: 5 } })
    const bounded = await pageReq(io, 'x', { kinds: [30166], since: NOW - 45 }, { timeoutMs: 1000 })
    expect(bounded.events.every((e) => e.created_at >= NOW - 50)).toBe(true)
    const capped = await pageReq(io, 'x', { kinds: [30166] }, { timeoutMs: 1000, maxPages: 2 })
    expect(capped.complete).toBe(false)
    expect(capped.notes.join()).toMatch(/stopped after 2 pages/)
  })
  it('stops when the budget is spent', async () => {
    let t = 0
    const { io } = fakeIo({ x: { events: many, maxLimit: 5 } })
    const r = await pageReq(io, 'x', { kinds: [30166] }, { timeoutMs: 10, now: () => (t += 20) })
    expect(r.complete).toBe(false)
    expect(r.notes.join()).toMatch(/budget spent/)
  })
})

describe('collect (NIP-77 first, REQ fallback)', () => {
  const evs = [report(NW1, 'wss://a.example', NOW), report(NW1, 'wss://b.example', NOW - 1)]
  it('uses NIP-77 when offered and transfers only what we lack', async () => {
    const { io, calls } = fakeIo({ x: { events: evs, nip77: true } })
    const r = await collect(io, 'x', { kinds: [30166] }, { timeoutMs: 1000, have: [evs[0]!] })
    expect(r.method).toBe('nip77')
    expect(r.events.map((e) => e.id)).toEqual([evs[1]!.id])
    expect(calls.map((c) => c.op)).toEqual(['sync'])
  })
  it('falls back to REQ paging when NIP-77 is not offered, and remembers it', async () => {
    const { io } = fakeIo({ x: { events: evs } })
    const r = await collect(io, 'x', { kinds: [30166] }, { timeoutMs: 1000 })
    expect(r).toMatchObject({ method: 'req', complete: true, noNip77: true })
    expect(r.events).toHaveLength(2)
  })
  it('a sync that does not finish keeps what it got and pages the rest', async () => {
    const { io } = fakeIo({ x: { events: evs, nip77: true, syncHangs: true } })
    const r = await collect(io, 'x', { kinds: [30166] }, { timeoutMs: 1000 })
    expect(r.method).toBe('req')
    expect(r.events).toHaveLength(2)
    expect(r.notes.join()).toMatch(/NIP-77 timeout/)
  })
  it('skips NIP-77 for a relay known not to offer it', async () => {
    const { io, calls } = fakeIo({ x: { events: evs, nip77: true } })
    await collect(io, 'x', { kinds: [30166] }, { timeoutMs: 1000, noSync: true })
    expect(calls.every((c) => c.op === 'req')).toBe(true)
  })
})

describe('fetchNip66', () => {
  const seedEvents = [
    announce(NW1, '3600'),
    announce(NW2, '14400'),
    announce(OTHER, '21600'),
    announce(NOFREQ),
    outbox(NW1, ['wss://outbox.example/', 'wss://hidden.onion']),
    ev(NW1, 0, NOW - 100, [], JSON.stringify({ name: 'one' })),
    report(NW1, 'wss://a.example/', NOW - 10),
    report(OTHER, 'wss://third.example/', NOW - 10),
    report(NOFREQ, 'wss://nofreq.example/', NOW - 10),
  ]
  const outboxEvents = [
    report(NW2, 'ws://x.onion/', NOW - 20),
    report(NW1, 'wss://A.example', NOW - 3600 * 50), // older version of a relay the seed has: newest wins
    ev(NW1, 1066, NOW - 3600, [
      ['r', 'wss://a.example/'],
      ['rtt-open', '90'],
    ]),
    ev(NW1, 1066, NOW - 3600 * 24 * 40, [
      ['r', 'wss://a.example/'],
      ['O', 'down'],
    ]),
    ev(NW1, 1066, NOW - 3600 * 24 * 3, [
      ['r', 'wss://a.example/'],
      ['O', 'down'],
    ]),
  ]
  const base = (relays: Record<string, FakeRelay>, over: Partial<FetchOptions> = {}) => {
    const { io, calls } = fakeIo(relays)
    const opts: FetchOptions = {
      seeds: ['wss://seed.example'],
      indexers: ['wss://index.example'],
      multiplier: 1.1,
      maxSyncRelays: 10,
      relayTimeoutMs: 1000,
      timeoutMs: 10_000,
      concurrency: 3,
      now: NOW,
      io,
      verify: (e) => e.sig === 'sig',
      monitors: [NW1, NW2],
      ...over,
    }
    return { opts, calls }
  }
  const relays = (): Record<string, FakeRelay> => ({
    'wss://seed.example': { events: seedEvents },
    'wss://index.example': { events: [] },
    'wss://outbox.example': { events: outboxEvents, nip77: true },
  })

  it('discovers monitors, syncs the monitors’ NIP-65 relays and takes only the selected monitors’ reports', async () => {
    const { opts, calls } = base(relays())
    const r = await fetchNip66(opts)
    const reports = r.events.filter((e) => e.kind === 30166)
    const by = (pks: string[]) =>
      reports
        .filter((e) => pks.includes(e.pubkey))
        .map((e) => e.tags[0]![1])
        .sort()
    expect(by([NW1, NW2])).toEqual(['ws://x.onion/', 'wss://a.example/'])
    // the other valid announcer is probed (its newest report, then its current ones) for its activity and relay
    // count only; one without a valid frequency is not
    expect(by([OTHER])).toEqual(['wss://third.example/'])
    expect(by([NOFREQ])).toEqual([])
    expect(r.uncounted).toEqual([])
    expect(r.counts.otherMonitorReports).toBe(1)
    expect(r.relays.map((s) => [s.url, s.method])).toEqual([
      ['wss://seed.example', 'req'],
      ['wss://outbox.example', 'nip77'],
    ])
    // the 30166 filter is author-restricted and has no since
    const f = calls.find((c) => c.filter.kinds?.includes(30166))!.filter
    expect(f.authors).toEqual([NW1, NW2].sort())
    expect(f.since).toBeUndefined()
    // every announcement is kept (the runtime lists them), the unselected monitors' reports are not
    expect(r.events.filter((e) => e.kind === 10166)).toHaveLength(4)
    expect(r.counts).toMatchObject({
      monitorsAnnounced: 4,
      monitorsValid: 2,
      syncRelays: 2,
      syncRelaysNip77: 1,
    })
    expect(r.degraded.join()).toMatch(/1 monitor announcements without a valid frequency/)
  })

  it('history: transitions over the uptime range, heartbeats over the RTT range plus one cycle', async () => {
    const { opts, calls } = base(relays())
    const r = await fetchNip66(opts)
    expect(r.historyRelays).toEqual(['wss://outbox.example'])
    const hist = r.events.filter((e) => e.kind === 1066)
    expect(hist).toHaveLength(2) // the 40-day-old transition is outside the uptime range
    const hb = calls.filter(
      (c) => c.filter.kinds?.includes(1066) && !c.filter['#O'] && !c.filter['#C'] && c.filter.limit !== 1,
    )
    const sinces = hb.map((c) => NOW - c.filter.since!).sort((a, b) => a - b)
    expect(sinces).toEqual([RANGE.rttHours * 3600 + 3960, RANGE.rttHours * 3600 + 15840])
    const tr = calls.find((c) => c.filter['#O'])!.filter
    expect(tr.since).toBe(NOW - RANGE.uptimeDays * 86400)
  })

  it('changes: a query of their own on every relay, for the checks that saw one', async () => {
    const t = [
      ['r', 'wss://a.example/'],
      ['C', 'version', '1', '2'],
    ]
    const change = ev(NW1, 1066, NOW - 3600 * 5, t)
    const rs = relays()
    rs['wss://outbox.example']!.events = [
      ...outboxEvents,
      change,
      ev(NW1, 1066, NOW - 3600 * 25, t),
      ev(OTHER, 1066, NOW - 60, t),
    ]
    const { opts, calls } = base(rs)
    const r = await fetchNip66(opts)
    expect(r.events.filter((e) => e.kind === 1066 && e.tags.some((x) => x[0] === 'C'))).toContainEqual(change)
    const asked = calls.filter((c) => c.filter['#C'])
    expect([...new Set(asked.map((c) => c.url))].sort()).toEqual([
      'wss://outbox.example',
      'wss://seed.example',
    ])
    expect(asked[0]!.filter).toMatchObject({
      kinds: [1066],
      '#C': ['software', 'version', 'pubkey', 'self', 'nips', 'name'],
      authors: [NW1, NW2],
      since: NOW - CHANGE_RANGE_S,
    })
    // they don't wait for the reports or the history
    const first = (f: (c: (typeof calls)[number]) => boolean) => calls.findIndex(f)
    expect(first((c) => Boolean(c.filter['#C']))).toBeLessThan(
      first((c) => Boolean(c.filter.kinds?.includes(30166))),
    )
  })

  it('changes survive a full history that could not be read', async () => {
    const rs = relays()
    const change = ev(NW1, 1066, NOW - 60, [
      ['r', 'wss://a.example/'],
      ['C', 'name'],
    ])
    rs['wss://outbox.example']!.events = [...outboxEvents, change]
    const { opts } = base(rs)
    const { io } = opts as { io: NonNullable<FetchOptions['io']> }
    const r = await fetchNip66({
      ...opts,
      io: {
        ...io,
        sync: async () => ({ events: [], complete: false, unsupported: true }),
        req: async (url, f, ms) =>
          f.kinds?.includes(1066) && !f['#C']
            ? { events: [], eose: false, error: 'timeout' }
            : io.req(url, f, ms),
      },
    })
    expect(r.events.filter((e) => e.kind === 1066)).toEqual([change])
  })

  it('a relay that ignores the tag filter adds no ordinary checks through it', async () => {
    const rs = relays()
    const { opts } = base(rs)
    const { io } = opts as { io: NonNullable<FetchOptions['io']> }
    const r = await fetchNip66({
      ...opts,
      io: {
        ...io,
        sync: async () => ({ events: [], complete: false, unsupported: true }),
        req: async (url, f, ms) => {
          if (f.kinds?.includes(1066) && !f['#C']) return { events: [], eose: true }
          const { '#C': _c, ...rest } = f
          return io.req(url, rest, ms)
        },
      },
    })
    expect(r.events.some((e) => e.kind === 1066)).toBe(false)
  })

  it('drops events with bad signatures, falling back to the next newest version', async () => {
    const forged = { ...report(NW1, 'wss://a.example/', NOW), sig: 'forged' }
    const rs = relays()
    rs['wss://seed.example']!.events = [...seedEvents, forged]
    const { opts } = base(rs)
    const r = await fetchNip66(opts)
    const a = r.events.filter((e) => e.kind === 30166 && e.tags[0]![1]!.toLowerCase().startsWith('wss://a.'))
    expect(a.map((e) => e.created_at)).toEqual([NOW - 10])
    expect(r.counts.invalidSignatures).toBeGreaterThanOrEqual(1)
  })

  it('history-only (API mode) skips reports', async () => {
    const { opts, calls } = base(relays(), { reports: false })
    const r = await fetchNip66(opts)
    expect(r.events.some((e) => e.kind === 30166)).toBe(false)
    expect(calls.some((c) => c.filter.kinds?.includes(30166))).toBe(false)
  })

  it('reports configured monitors that have no announcement, and returns early without any', async () => {
    const { opts } = base(relays(), { monitors: ['9'.repeat(64)] })
    const r = await fetchNip66(opts)
    expect(r.degraded.join()).toMatch(/configured monitors have no valid 10166/)
    expect(r.degraded.join()).toMatch(/no selected monitor/)
    expect(r.events.some((e) => e.kind === 30166)).toBe(false)
  })

  it('every author when no monitor set is given; unreachable relays are skipped', async () => {
    const { opts, calls } = base(relays(), { monitors: [] })
    const r = await fetchNip66(opts)
    expect(r.events.filter((e) => e.kind === 30166).length).toBe(3)
    expect(calls.some((c) => c.url.includes('.onion'))).toBe(false)
  })
})
