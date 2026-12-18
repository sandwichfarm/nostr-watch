import { describe, expect, it } from 'vitest'
import { initialOrder, insertionQueue, keptRows, relayCount } from './monitors-model'
import type { MonitorRow } from '../../table/others'
import type { MonitorStateKey } from '../../domain/monitor-view'

const row = (pubkey: string, over: Partial<MonitorRow> = {}): MonitorRow => ({
  pubkey,
  name: pubkey,
  path: `/monitors/${pubkey}/`,
  nostrwatch: false,
  frequency: 3600,
  checks: [],
  networks: ['clearnet'],
  relaysSeen: 0,
  relaysReported: null,
  lastReport: null,
  located: false,
  ...over,
})

describe('relayCount', () => {
  it('the snapshot count for the build’s monitors, else the counted one, else unknown (never 0)', () => {
    expect(relayCount(row('a', { relaysSeen: 5 }), true)).toBe(5)
    expect(relayCount(row('a', { relaysSeen: 0, lastReport: 1 }), true)).toBe(0)
    expect(relayCount(row('a', { relaysSeen: 0, lastReport: null }), true)).toBeNull()
    expect(relayCount(row('a', { relaysSeen: 0 }), false)).toBeNull()
    expect(relayCount(row('a', { relaysReported: 7 }), false)).toBe(7)
    expect(relayCount(row('a', { relaysReported: 0 }), false)).toBe(0)
    expect(relayCount(row('a'), false, 3)).toBe(3)
    expect(relayCount(row('a'), false, null)).toBeNull()
  })
})

describe('initialOrder', () => {
  const act: Record<string, MonitorStateKey> = {
    a: 'silent',
    b: 'on',
    c: 'overdue',
    d: 'on',
    e: 'behind',
    f: 'on',
  }
  const counts: Record<string, number | null> = { a: 1, b: 10, c: 50, d: null, e: 3, f: 10 }
  const rows = ['a', 'b', 'c', 'd', 'e', 'f'].map((k) => row(k, { name: k.toUpperCase() }))
  it('in use first, then activity, then the most relays, then the name', () => {
    const out = initialOrder(
      rows,
      (r) => r.pubkey === 'a' || r.pubkey === 'c',
      (r) => act[r.pubkey]!,
      (r) => counts[r.pubkey]!,
    )
    expect(out.map((r) => r.pubkey)).toEqual(['c', 'a', 'b', 'f', 'd', 'e'])
  })
  it('does not touch its input', () => {
    const copy = [...rows]
    initialOrder(
      rows,
      () => false,
      () => 'on',
      () => 0,
    )
    expect(rows).toEqual(copy)
  })
})

describe('keptRows', () => {
  const rows = [row('a'), row('b'), row('c')]
  it('hide inactive keeps the active rows and every row in use', () => {
    const kept = keptRows(
      rows,
      true,
      (r) => r.pubkey === 'a',
      (r) => r.pubkey === 'c',
    )
    expect([...kept].sort()).toEqual(['a', 'c'])
    expect(
      keptRows(
        rows,
        false,
        () => false,
        () => false,
      ).size,
    ).toBe(3)
  })
})

describe('insertionQueue', () => {
  it('holds monitors while the visitor uses the table, then hands them over once, in arrival order', () => {
    let busy = true
    const q = insertionQueue(() => busy)
    expect(q.add('x')).toBe(false)
    q.add('y')
    q.add('x')
    expect(q.size()).toBe(2)
    expect(q.flush()).toEqual([])
    busy = false
    expect(q.flush()).toEqual(['x', 'y'])
    expect(q.flush()).toEqual([])
    expect(q.add('z')).toBe(true)
  })
})
