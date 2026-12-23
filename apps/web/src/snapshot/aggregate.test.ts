import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { aggregate, decodeGeohash, median, label, tagValues } from './aggregate.ts'
import { softwareFamily } from '../domain/software-view.ts'
import { buildFixtureSnapshot, type Nip66Sample } from './fixture.ts'
import { NOSTRWATCH_MONITORS } from './monitors.ts'
import { parseSnapshot, SnapshotError, type RawEvent } from './schema.ts'

const sample = JSON.parse(
  readFileSync(new URL('../../fixtures/nip66.sample.json', import.meta.url), 'utf8'),
) as Nip66Sample
const committed = readFileSync(new URL('../../fixtures/snapshot.fixture.json', import.meta.url), 'utf8')

const A = 'a'.repeat(64)
const B = 'b'.repeat(64)
const C = 'c'.repeat(64)
const D = 'd'.repeat(64)
let n = 0
const ev = (p: Partial<RawEvent> & { kind: number }): RawEvent => ({
  id: (n++).toString(16).padStart(64, '0'),
  pubkey: A,
  created_at: 1_000_000,
  tags: [],
  content: '',
  sig: '',
  ...p,
})

describe('helpers', () => {
  it('decodes geohashes and rejects invalid ones', () => {
    expect(decodeGeohash('u173zq')).toEqual([52.375, 4.894])
    expect(decodeGeohash('')).toBeNull()
    expect(decodeGeohash('ail')).toBeNull()
  })
  it('derives software families', () => {
    expect(softwareFamily('https://github.com/hoytech/strfry')).toBe('strfry')
    expect(softwareFamily('https://gitlab.com/x/Nostr-RS-Relay.git')).toBe('nostr-rs-relay')
    expect(softwareFamily('git+https://example.com/a/b/khatru/')).toBe('khatru')
    expect(softwareFamily(null)).toBeNull()
    expect(softwareFamily('')).toBeNull()
  })
  it('computes medians', () => {
    expect(median([])).toBeNull()
    expect(median([3, 1, 2])).toBe(2)
    expect(median([1, 2, 3, 6])).toBe(2)
  })
  it('reads tags and labels', () => {
    const e = ev({
      kind: 30166,
      tags: [
        ['l', 'NL', 'countryCode'],
        ['N', '1'],
        ['N', 'x'],
      ],
    })
    expect(label(e, 'countryCode')).toBe('NL')
    expect(label(e, 'nope')).toBeNull()
    expect(tagValues(e, 'N')).toEqual(['1', 'x'])
  })
})

describe('aggregate (synthetic)', () => {
  const mon = ev({
    kind: 10166,
    pubkey: A,
    tags: [
      ['frequency', '3600'],
      ['c', 'read'],
      ['c', 'open'],
      ['g', 'u17'],
      ['g', 'u173zq'],
    ],
  })
  const monNoTags = ev({ kind: 10166, pubkey: B, created_at: 999_999 })
  // D announces a 6-hour cadence: its reports stay current four times longer than A's
  const monD = ev({ kind: 10166, pubkey: D, tags: [['frequency', '21600']] })
  const prof = ev({
    kind: 0,
    pubkey: C,
    content: JSON.stringify({ display_name: 'Op', nip05: 'Op@Example.com', about: '  runs relays  ' }),
  })
  const badProf = ev({ kind: 0, pubkey: B, content: '{not json' })
  const t0 = 2_000_000
  const r1a = ev({
    kind: 30166,
    pubkey: A,
    created_at: t0,
    content: JSON.stringify({
      name: 'One',
      pubkey: C,
      limitation: { restricted_writes: true },
      version: '9',
    }),
    tags: [
      ['d', 'wss://one.example/'],
      ['rtt-open', '100'],
      ['rtt-read', '200'],
      ['N', '11'],
      ['N', '1'],
      ['N', '1'],
      ['R', 'auth'],
      ['R', '!payment'],
      ['s', 'https://github.com/hoytech/strfry'],
      ['l', 'US', 'countryCode'],
      ['g', 'dr5reg'],
    ],
  })
  const r1old = ev({
    kind: 30166,
    pubkey: A,
    created_at: t0 - 10,
    tags: [
      ['d', 'wss://one.example/'],
      ['rtt-open', '999'],
    ],
  })
  const r1b = ev({
    kind: 30166,
    pubkey: D,
    created_at: t0 - 5,
    tags: [
      ['d', 'wss://ONE.example'],
      ['rtt-open', '300'],
    ],
  })
  // B has no valid frequency: its report is ignored
  const r1unannounced = ev({
    kind: 30166,
    pubkey: B,
    created_at: t0,
    tags: [
      ['d', 'wss://one.example/'],
      ['rtt-open', '1'],
    ],
  })
  const r2 = ev({
    kind: 30166,
    pubkey: A,
    created_at: t0 - 5000,
    content: '[]',
    tags: [
      ['d', 'ws://two.example'],
      ['p', C],
      ['s', 'https://github.com/hoytech/strfry'],
    ],
  })
  const r3 = ev({
    kind: 30166,
    pubkey: A,
    created_at: t0 - 3600 * 100,
    content: '{bad',
    tags: [['d', 'wss://three.example']],
  })
  const foreign = ev({
    kind: 30166,
    pubkey: 'f'.repeat(64),
    created_at: t0 + 50,
    tags: [['d', 'wss://one.example/']],
  })
  const noD = ev({ kind: 30166, pubkey: A, tags: [['d', 'not-a-url']] })
  const future = ev({ kind: 30166, pubkey: A, created_at: t0 + 3600, tags: [['d', 'wss://future.example']] })
  const ancient = ev({
    kind: 30166,
    pubkey: A,
    created_at: t0 - 40 * 86400,
    tags: [['d', 'wss://dead.example']],
  })
  const events = [
    mon,
    monNoTags,
    monD,
    prof,
    badProf,
    r1a,
    r1old,
    r1b,
    r1unannounced,
    r2,
    r3,
    foreign,
    noD,
    future,
    ancient,
  ]

  const opts = { now: t0, named: { [A]: 'amsterdam' }, multiplier: 1.1 }
  const s = aggregate(events, opts)

  it('takes only announced monitors with a valid frequency, and the newest report per monitor and relay', () => {
    // r1a, r1old, r1b (D), r2, r3 and the dead one are judged (r1old then loses to r1a); B (no frequency) and the
    // stranger are unannounced; the future-dated one is rejected
    expect(s.meta.counts.events30166).toBe(6)
    expect(s.meta.counts.unannouncedReports).toBe(2)
    expect(s.meta.counts.invalidAnnouncements).toBe(1)
    expect(s.meta.counts.futureReports).toBe(1)
    expect(s.meta.counts.relaysDead).toBe(1)
    const one = s.relays.find((r) => r.url === 'wss://one.example/')!
    expect(one.observations.map((o) => o.open)).toEqual([100, 300])
    expect(one.rtt).toEqual({ open: 200, read: 200, write: null })
    expect(one.seenBy).toBe(2)
  })
  it('merges URL variants of one relay (case, trailing slash)', () => {
    expect(s.relays.filter((r) => r.host === 'one.example')).toHaveLength(1)
  })
  it('restricts reports to the selected monitors when given, keeping every announcement listed', () => {
    const onlyA = aggregate(events, { ...opts, monitors: [A] })
    const one = onlyA.relays.find((r) => r.url === 'wss://one.example/')!
    expect(one.observations.map((o) => o.monitor)).toEqual([A])
    expect(onlyA.meta.counts.unselectedReports).toBe(1)
    expect(onlyA.monitors.map((m) => m.pubkey).sort()).toEqual([A, D])
  })
  it('tallies the other monitors’ reports per monitor (last report, relays currently reported), never as rows', () => {
    const late = ev({
      kind: 30166,
      pubkey: D,
      created_at: t0 - 10 * 86400,
      tags: [['d', 'wss://late.example']],
    })
    const onlyA = aggregate([...events, late], { ...opts, monitors: [A] })
    const d = onlyA.monitors.find((m) => m.pubkey === D)!
    const dReports = events.filter((e) => e.kind === 30166 && e.pubkey === D && e.created_at <= t0)
    expect(d.lastReport).toBe(Math.max(...dReports.map((e) => e.created_at)))
    expect(d.relaysSeen).toBe(0)
    // the lapsed report is not counted as a relay it currently reports
    expect(d.relaysReported).toBe(dReports.length)
    // and which relays those are, under the URLs the relay rows use, with its own open RTT
    expect(d.reports).toHaveLength(dReports.length)
    expect(d.reports!.map(([url]) => url)).not.toContain('wss://late.example/')
    const again = (open: string, at: number, d: string) =>
      ev({
        kind: 30166,
        pubkey: D,
        created_at: at,
        tags: [
          ['d', d],
          ['rtt-open', open],
        ],
      })
    const twice = aggregate(
      [...events, again('90', t0 - 20, 'wss://Twice.example'), again('70', t0 - 10, 'wss://twice.example/')],
      { ...opts, monitors: [A] },
    ).monitors.find((m) => m.pubkey === D)!
    expect(twice.reports!.filter(([url]) => url.includes('twice'))).toEqual([['wss://twice.example/', 70]])
    expect(twice.relaysReported).toBe(dReports.length + 1)
    expect(onlyA.relays.some((r) => r.url === 'wss://late.example/')).toBe(false)
    expect(onlyA.monitors.find((m) => m.pubkey === A)!.relaysReported).toBeUndefined()
    expect(onlyA.monitors.find((m) => m.pubkey === A)!.reports).toBeUndefined()
    // reports that couldn't all be read: unknown, not a partial count
    const partial = aggregate(events, { ...opts, monitors: [A], uncounted: [D] })
    expect(partial.monitors.find((m) => m.pubkey === D)!.relaysReported).toBeNull()
  })
  it('derives NIP-11 facts, requirements and geo from the newest report', () => {
    const one = s.relays.find((r) => r.url === 'wss://one.example/')!
    expect(one).toMatchObject({
      host: 'one.example',
      proto: 'wss',
      name: 'One',
      nips: [1, 11],
      cc: 'US',
      operator: C,
      requirements: { auth: true, payment: false, pow: false, writes: true },
      software: { family: 'strfry', version: '9' },
    })
    expect(one.geo).not.toBeNull()
  })
  it('falls back to p tags for operators and tolerates bad content', () => {
    const two = s.relays.find((r) => r.url === 'ws://two.example/')!
    expect(two.operator).toBe(C)
    expect(two.proto).toBe('ws')
    expect(two.name).toBeNull()
    const three = s.relays.find((r) => r.url === 'wss://three.example/')!
    expect(three.software.family).toBeNull()
  })
  it('judges each relay by its monitors’ own frequency × multiplier, never synthesized', () => {
    const state = Object.fromEntries(s.relays.map((r) => [r.host, r.state]))
    // two: 5000 s old for a 3600 s monitor (window 3960): lapsed, but within one more window → stale
    expect(state).toEqual({ 'one.example': 'online', 'two.example': 'stale', 'three.example': 'offline' })
    expect(s.meta.synthesized).toEqual([])
    expect(s.meta.freshnessMultiplier).toBe(1.1)
  })
  it('a lapsed 1-hour report and a current 6-hour report: online, counted once as current', () => {
    const at = t0 + 5000 // A's r1a is now 5000 s old (lapsed); D's r1b is 5005 s old (current for 21600)
    const later = aggregate(events, { ...opts, now: at })
    const one = later.relays.find((r) => r.host === 'one.example')!
    expect(one.state).toBe('online')
    expect(one.seenBy).toBe(1)
    expect(one.rtt.open).toBe(300)
  })
  it('labels monitors and counts their reports', () => {
    const m = s.monitors.find((x) => x.pubkey === A)!
    expect(m).toMatchObject({
      name: 'amsterdam',
      nostrwatch: true,
      frequency: 3600,
      checks: ['open', 'read'],
      networks: ['clearnet'],
      relaysSeen: 3,
    })
    expect(s.monitors.find((x) => x.pubkey === B)).toBeUndefined()
    expect(m.geo).toEqual(decodeGeohash('u173zq'))
    const d = s.monitors.find((x) => x.pubkey === D)!
    expect(d).toMatchObject({ name: null, frequency: 21600, geo: null, relaysSeen: 1 })
  })
  it('groups operators and software', () => {
    expect(s.operators).toEqual([
      {
        pubkey: C,
        name: 'Op',
        // the profile's claim, normalised (lowercase) and trimmed; nothing verifies it here
        nip05: 'op@example.com',
        about: 'runs relays',
        relays: ['wss://one.example/', 'ws://two.example/'].sort(),
      },
    ])
    expect(s.software[0]).toMatchObject({ family: 'strfry', relays: 2, versions: { '9': 1, unknown: 1 } })
    expect(s.network).toMatchObject({ relays: 3, online: 1, stale: 1, offline: 1, operators: 1, software: 1 })
  })
  it('trims to maxRelays, online first', () => {
    const top = aggregate(events, { ...opts, maxRelays: 1 })
    expect(top.meta.counts.relaysObserved).toBe(3)
    expect(top.relays.map((r) => r.host)).toEqual(['one.example'])
  })
  it('counts relays by network, from the n tag or the URL', () => {
    const tor = ev({ kind: 30166, pubkey: A, created_at: t0, tags: [['d', 'ws://abc.onion']] })
    const x = aggregate([...events, tor], opts)
    expect(x.network.byNetwork).toMatchObject({
      clearnet: { relays: 3, online: 1 },
      tor: { relays: 1, online: 1 },
    })
  })
  it('is deterministic regardless of input order', () => {
    const shuffled = [...events].reverse()
    expect(JSON.stringify(aggregate(shuffled, opts))).toBe(JSON.stringify(s))
  })
})

describe('operator profiles', () => {
  const relay = (pubkey: string) =>
    ev({
      kind: 30166,
      pubkey: A,
      created_at: 2_000_000,
      content: JSON.stringify({ pubkey }),
      tags: [['d', 'wss://op.example/']],
    })
  it('drops a nip-05 that is not an identifier, and keeps the rest', () => {
    const p = ev({
      kind: 0,
      pubkey: C,
      content: JSON.stringify({ name: 'x', nip05: 'not an id <script>', about: 42 }),
    })
    const mon = ev({ kind: 10166, pubkey: A, tags: [['frequency', '3600']] })
    const op = aggregate([p, mon, relay(C)], {}).operators[0]!
    expect(op).toMatchObject({ name: 'x', nip05: null, about: null })
  })
  it('keeps an http(s) profile picture and drops anything else', () => {
    const mon = ev({ kind: 10166, pubkey: A, tags: [['frequency', '3600']] })
    const pictureOf = (picture: unknown) => {
      const p = ev({ kind: 0, pubkey: C, content: JSON.stringify({ name: 'x', picture }) })
      return aggregate([p, mon, relay(C)], {}).operators[0]!.picture
    }
    expect(pictureOf(' https://img.example/a.png ')).toBe('https://img.example/a.png')
    for (const bad of ['', 'javascript:alert(1)', 'data:image/png;base64,AA', 'https://a b', 42, null])
      expect(pictureOf(bad), String(bad)).toBeUndefined()
    expect(pictureOf(`https://img.example/${'a'.repeat(1024)}`)).toBeUndefined()
  })
  it('carries only the latest valid Lightning address claim for monitors and operators', () => {
    const mon = ev({ kind: 10166, pubkey: A, tags: [['frequency', '3600']] })
    const profile = (pubkey: string, lud16: unknown, created_at = 1_000_000) =>
      ev({ kind: 0, pubkey, created_at, content: JSON.stringify({ lud16 }) })
    const input = [mon, relay(C), profile(A, 'monitor@Example.com'), profile(C, 'operator@Example.org')]
    const snap = aggregate(input, {})
    expect(snap.monitors[0]?.lud16).toBe('monitor@example.com')
    expect(snap.operators[0]?.lud16).toBe('operator@example.org')
    const replaced = aggregate(
      [...input, profile(A, 'https://bad.example/zap', 1_000_001), profile(C, null, 1_000_001)],
      {},
    )
    expect(replaced.monitors[0]?.lud16).toBeUndefined()
    expect(replaced.operators[0]?.lud16).toBeUndefined()
    expect(() =>
      parseSnapshot({ ...snap, monitors: snap.monitors.map((m) => ({ ...m, lud16: 'http://bad.example' })) }),
    ).toThrow(SnapshotError)
  })

  it('still parses snapshots without monitor and operator Lightning addresses', () => {
    const good = parseSnapshot(JSON.parse(committed))
    const old = {
      ...good,
      monitors: good.monitors.map(({ lud16: _, ...m }) => m),
      operators: good.operators.map(({ lud16: _, ...o }) => o),
    }
    expect(() => parseSnapshot(old)).not.toThrow()
    expect(parseSnapshot(old).monitors.every((m) => m.lud16 === undefined)).toBe(true)
  })
  it('still parses a snapshot written before operators carried nip05 and about', () => {
    const good = JSON.parse(committed)
    const old = { ...good, operators: good.operators.map(({ nip05: _n, about: _a, ...o }: any) => o) }
    expect(() => parseSnapshot(old)).not.toThrow()
  })
})

describe('schema', () => {
  it('rejects synthesized data and bad shapes', () => {
    const good = JSON.parse(committed)
    expect(() => parseSnapshot({ ...good, meta: { ...good.meta, synthesized: ['uptime'] } })).toThrow(
      SnapshotError,
    )
    expect(() => parseSnapshot({ snapshotVersion: 2 })).toThrow(/invalid snapshot/)
    expect(() => parseSnapshot(null)).toThrow(/\(root\)/)
  })
})

describe('committed fixture', () => {
  it('matches a fresh aggregation of the recorded sample (golden)', () => {
    const changes = JSON.parse(
      readFileSync(new URL('../../fixtures/changes.synthetic.json', import.meta.url), 'utf8'),
    )
    const fresh = JSON.stringify(buildFixtureSnapshot(sample, changes.events), null, 1) + '\n'
    const hash = (s: string) => createHash('sha256').update(s).digest('hex')
    expect(hash(fresh)).toBe(hash(committed))
  })
  it('validates and stays within size limits', () => {
    const s = parseSnapshot(JSON.parse(committed))
    expect(s.relays.length).toBeGreaterThanOrEqual(150)
    expect(s.monitors.filter((m) => m.nostrwatch).length).toBeGreaterThanOrEqual(
      Object.keys(NOSTRWATCH_MONITORS).length - 1,
    )
    const size = readFileSync(new URL('../../fixtures/nip66.sample.json', import.meta.url)).byteLength
    expect(size).toBeLessThanOrEqual(2 * 1024 * 1024)
  })
})

describe('relay changes in the snapshot', () => {
  const pk = 'a'.repeat(64)
  const at = 1_800_000_000
  const e = (kind: number, tags: string[][], id: string) => ({
    id: id.repeat(64),
    pubkey: pk,
    created_at: at,
    kind,
    tags,
    content: '',
    sig: '',
  })
  const base = [
    e(10166, [['frequency', '3600']], '1'),
    e(
      30166,
      [
        ['d', 'wss://r.example/'],
        ['rtt-open', '9'],
      ],
      '2',
    ),
  ]
  it('are listed when there is history, and absent (not empty) when there is none', () => {
    const beat = (extra: string[][]) => e(1066, [['r', 'wss://r.example/'], ['rtt-open', '9'], ...extra], '3')
    expect(aggregate(base, { now: at }).changes).toBeUndefined()
    expect(aggregate([...base, beat([])], { now: at }).changes).toEqual([])
    expect(aggregate([...base, beat([['C', 'version', '1', '2']])], { now: at }).changes).toMatchObject([
      { field: 'version', from: '1', to: '2', at },
    ])
  })
})
