import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { aggregate, decodeGeohash, median, softwareFamily, label, tagValues } from './aggregate.ts'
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
    pubkey: B,
    created_at: t0 - 5,
    tags: [
      ['d', 'wss://one.example/'],
      ['rtt-open', '300'],
    ],
  })
  const r2 = ev({
    kind: 30166,
    pubkey: A,
    created_at: t0 - 3600 * 3,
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
  const events = [mon, monNoTags, prof, badProf, r1a, r1old, r1b, r2, r3, foreign, noD]

  const s = aggregate(events, { monitors: [A, B], named: { [A]: 'amsterdam' }, leniency: 1.2 })

  it('keeps only allowed monitors and the newest report per monitor', () => {
    expect(s.meta.counts.events30166).toBe(5)
    const one = s.relays.find((r) => r.url === 'wss://one.example/')!
    expect(one.observations.map((o) => o.open)).toEqual([100, 300])
    expect(one.rtt).toEqual({ open: 200, read: 200, write: null })
    expect(one.seenBy).toBe(2)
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
    const two = s.relays.find((r) => r.url === 'ws://two.example')!
    expect(two.operator).toBe(C)
    expect(two.proto).toBe('ws')
    expect(two.name).toBeNull()
    const three = s.relays.find((r) => r.url === 'wss://three.example')!
    expect(three.software.family).toBeNull()
  })
  it('derives liveness from observation age, never synthesized', () => {
    const state = Object.fromEntries(s.relays.map((r) => [r.host, r.state]))
    expect(state).toEqual({ 'one.example': 'online', 'two.example': 'stale', 'three.example': 'offline' })
    expect(s.meta.synthesized).toEqual([])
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
    expect(m.geo).toEqual(decodeGeohash('u173zq'))
    const b = s.monitors.find((x) => x.pubkey === B)!
    expect(b).toMatchObject({ name: null, frequency: 3600, geo: null, relaysSeen: 1 })
  })
  it('groups operators and software', () => {
    expect(s.operators).toEqual([
      {
        pubkey: C,
        name: 'Op',
        // the profile's claim, normalised (lowercase) and trimmed; nothing verifies it here
        nip05: 'op@example.com',
        about: 'runs relays',
        relays: ['wss://one.example/', 'ws://two.example'].sort(),
      },
    ])
    expect(s.software[0]).toMatchObject({ family: 'strfry', relays: 2, versions: { '9': 1, unknown: 1 } })
    expect(s.network).toMatchObject({ relays: 3, online: 1, stale: 1, offline: 1, operators: 1, software: 1 })
  })
  it('accepts every author when no monitor list is given, and trims to maxRelays', () => {
    const all = aggregate(events, { monitors: [], maxRelays: 1 })
    expect(all.meta.counts.relaysObserved).toBe(3)
    expect(all.relays).toHaveLength(1)
    expect(all.meta.counts.events30166).toBe(6)
  })
  it('is deterministic regardless of input order', () => {
    const shuffled = [...events].reverse()
    expect(
      JSON.stringify(aggregate(shuffled, { monitors: [A, B], named: { [A]: 'amsterdam' }, leniency: 1.2 })),
    ).toBe(JSON.stringify(s))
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
    const op = aggregate([p, relay(C)], { monitors: [A] }).operators[0]!
    expect(op).toMatchObject({ name: 'x', nip05: null, about: null })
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
    const fresh = JSON.stringify(buildFixtureSnapshot(sample), null, 1) + '\n'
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
