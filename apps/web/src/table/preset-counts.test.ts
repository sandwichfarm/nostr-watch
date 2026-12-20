import { describe, expect, it, vi } from 'vitest'
import { createEngine } from './engine.ts'
import { relayFields } from './fields.ts'
import { createPresetCounter, relaySearch } from './preset-counts.ts'
import { RELAY_FILTERS, type FilterPreset } from './presets.ts'
import { toRows } from './row.ts'

const rows = toRows([
  { url: 'ws://a.onion:8080', state: 'online', rtt: { open: 123 }, lastSeen: 90, nips: [29, 42] },
  { url: 'ws://b.onion', state: 'offline', nips: [50], name: 'library' },
  { url: 'ws://c.fips:9000/', state: 'online', cc: 'us' },
  { url: 'ws://d.i2p/', state: 'stale' },
  {
    url: 'wss://e.example/',
    state: 'online',
    software: { family: 'Library' },
    requirements: { payment: true },
  },
])

describe('relay preset counts', () => {
  it('uses the same search and rules as applying each preset, including online-only networks', () => {
    const fields = relayFields()
    const engine = createEngine(rows, fields, relaySearch)
    const counts = createPresetCounter(RELAY_FILTERS, fields)
    expect(Object.fromEntries(counts(rows))).toEqual({
      online: 3,
      all: 5,
      fast: 1,
      community: 1,
      paid: 1,
      auth: 1,
      search: 1,
      tor: 1,
      fips: 1,
      i2p: 0,
    })
    for (const search of ['', '  lIbRaRy ', 'US', 'c.fips', 'no results']) {
      const actual = counts(rows, search)
      for (const p of RELAY_FILTERS)
        expect(actual.get(p.id)).toBe(engine.run({ filter: p.filter, search }).length)
    }
  })

  it('reuses unchanged matches while recalculating nested age rules and updates to a row', () => {
    let now = 100
    const fields = relayFields(() => now)
    const network = vi.spyOn(fields.network!, 'get')
    const recent: FilterPreset = {
      id: 'recent',
      name: 'recent',
      pinned: true,
      filter: { mode: 'and', items: [{ mode: 'or', items: [{ f: 'last', op: 'within', v: '1m' }] }] },
    }
    const counter = createPresetCounter([...RELAY_FILTERS, recent], fields)
    expect(counter(rows).get('recent')).toBe(1)
    network.mockClear()
    now += 60
    expect(counter(rows).get('recent')).toBe(0)
    expect(network).not.toHaveBeenCalled()
    const next = rows.map((row) => (row.network === 'i2p' ? { ...row, state: 'online' as const } : row))
    expect(counter(next).get('i2p')).toBe(1)
    expect(network).toHaveBeenCalledTimes(3)
    expect(counter([]).get('all')).toBe(0)
  })
})
