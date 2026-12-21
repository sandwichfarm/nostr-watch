import { describe, expect, it } from 'vitest'
import {
  RECENT_S,
  SAME_UPDATE_S,
  byDay,
  clock,
  groupsOf,
  relayUpdates,
  shortDate,
  updateStats,
  updatesFilter,
  type UpdatesInput,
} from './relay-updates.ts'

const A = 'a'.repeat(64)
const B = 'b'.repeat(64)
const X = 'c'.repeat(64)
const K = '1'.repeat(64)
const NOW = 1_800_000_000
const R = 'wss://relay.example/'
let n = 0
const C = (field: string, ...v: string[]) => ['C', field, ...v]
/** A 1066, `h` hours before now */
const ev = (h: number, tags: string[][], pubkey = A, url = R) => ({
  id: (n++).toString(16).padStart(64, '0'),
  pubkey,
  created_at: NOW - h * 3600,
  kind: 1066,
  tags: [['r', url], ...tags],
})
const run = (events: ReturnType<typeof ev>[], over: Partial<UpdatesInput> = {}) =>
  relayUpdates({
    events,
    monitors: new Set([A, B]),
    isRelay: (u) => u.replace(/\/$/, '') === R.replace(/\/$/, ''),
    family: (u) => (u.includes('strfry') ? 'strfry' : null),
    now: NOW,
    ...over,
  })

describe('relayUpdates', () => {
  it('keeps every update, newest first, with what changed', () => {
    const u = run([ev(50, [C('version', '1', '2')]), ev(2, [C('version', '2', '3')])])
    expect(u.map((x) => x.lines.map((l) => l.text))).toEqual([['2 → 3'], ['1 → 2']])
    expect(u[0]!.at).toBe(NOW - 2 * 3600)
  })

  it('reads every field in the order that matters most, owner key first', () => {
    const [u] = run([
      ev(1, [
        C('name', 'Old', 'New'),
        C('nips', '[1,9]', '[1,50]'),
        C('pubkey', '', K),
        C('version', '1', '2'),
      ]),
    ])
    expect(u!.lines.map((l) => [l.field, l.text])).toEqual([
      ['pubkey', '11111111…1111 added'],
      ['version', '1 → 2'],
      ['nips', '+50 −9'],
      ['name', 'Old → New'],
    ])
    expect(groupsOf(u!)).toEqual(['keys', 'version', 'nips', 'name'])
  })

  it('counts the same update from several monitors close together once, first seen', () => {
    const u = run([ev(3, [C('version', '1', '2')], B), ev(4, [C('version', '1', '2')], A)])
    expect(u).toHaveLength(1)
    expect(u[0]!.monitors).toEqual([A, B])
    expect(u[0]!.at).toBe(NOW - 4 * 3600)
  })

  it('the same change much later is another update', () => {
    const h = SAME_UPDATE_S / 3600 + 1
    expect(run([ev(h + 1, [C('version', '1', '2')]), ev(1, [C('version', '1', '2')], B)])).toHaveLength(2)
  })

  it('leaves out other relays, monitors that do not count, no-op and unreadable changes', () => {
    expect(
      run([
        ev(1, [C('version', '1', '2')], A, 'wss://other.example/'),
        ev(1, [C('version', '1', '2')], X),
        ev(1, [C('version', '2', '2')]),
        ev(1, [C('rtt', '1', '2')]),
        ev(1, [['r', R]]),
        { ...ev(1, [C('version', '1', '2')]), kind: 30166 },
      ]),
    ).toEqual([])
  })

  it('reads a relay written without its trailing slash, and the same event once', () => {
    const e = ev(1, [C('name', 'a', 'b')], A, 'wss://relay.example')
    expect(run([e, e])).toHaveLength(1)
  })

  it('a change too long to publish reads as changed', () => {
    expect(run([ev(1, [C('name')])])[0]!.lines[0]!.text).toBe('changed')
  })
})

describe('updateStats', () => {
  it('counts updates in all and recently, per group, and who saw them', () => {
    const recent = RECENT_S / 3600 - 1
    const u = run([
      ev(recent + 100, [C('nips', '[1]', '[1,2]')], B),
      ev(recent, [C('self', '', K)]),
      ev(1, [C('version', '1', '2'), C('nips', '[1,2]', '[2]')]),
    ])
    const s = updateStats(u, NOW)
    expect(s).toMatchObject({ total: 3, recent: 2, last: NOW - 3600, first: NOW - (recent + 100) * 3600 })
    expect(s.byGroup).toEqual({ software: 0, version: 1, nips: 2, keys: 1, name: 0 })
    expect(s.recentByGroup).toEqual({ software: 0, version: 1, nips: 1, keys: 1, name: 0 })
    expect(new Set(s.monitors)).toEqual(new Set([A, B]))
  })
  it('nothing reported', () => {
    expect(updateStats([], NOW)).toMatchObject({ total: 0, last: null, first: null, recent: 0 })
  })
})

describe('days and dates', () => {
  it('groups by calendar day in the given zone, newest first', () => {
    const at = Date.UTC(2026, 11, 18, 6, 50) / 1000
    const u = [at, at - 3600, at - 86400].map((t, i) => ({ id: String(i), at: t, monitors: [A], lines: [] }))
    const d = byDay(u, 'UTC')
    expect(d.map((x) => [x.label, x.updates.length])).toEqual([
      ['fri 18 dec', 2],
      ['thu 17 dec', 1],
    ])
    expect(clock(at, 'UTC')).toBe('06:50')
  })
  it('a short date carries the year only when it is not this one', () => {
    const now = Date.UTC(2026, 11, 21) / 1000
    expect(shortDate(Date.UTC(2026, 3, 24) / 1000, now, 'UTC')).toBe('apr 24')
    expect(shortDate(Date.UTC(2025, 3, 24) / 1000, now, 'UTC')).toBe('apr 24 2025')
  })
})

it('asks for the checks with a change on this relay', () => {
  expect(updatesFilter(['wss://a/', 'wss://a'])).toEqual({
    kinds: [1066],
    '#r': ['wss://a/', 'wss://a'],
    '#C': ['software', 'version', 'pubkey', 'self', 'nips', 'name'],
    limit: 500,
  })
})
