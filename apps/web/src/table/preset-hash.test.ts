import { describe, expect, it } from 'vitest'
import { filterHash, normaliseFilter, setHash, stable } from './preset-hash.ts'
import type { Group } from './query.ts'
import { createPresets, RELAY_COLUMNS } from './presets.ts'
import { sanitizePresetsDoc } from './presets-doc.ts'
import { COLUMNS, relayFields } from './fields.ts'

const g = (mode: 'and' | 'or', ...items: Group['items']): Group => ({ mode, items })
const rule = (f: string, op: string, v: unknown) => ({ f, op, v })

describe('preset identity hash', () => {
  it('ignores key order, rule order and duplicate rules', () => {
    const a = g('and', rule('state', 'in', ['online']), rule('open', 'lt', 400))
    const b = JSON.parse(
      '{"items":[{"v":400,"op":"lt","f":"open"},{"op":"in","v":["online"],"f":"state"}],"mode":"and"}',
    )
    const c = g('and', rule('open', 'lt', 400), rule('state', 'in', ['online']), rule('open', 'lt', 400))
    expect(filterHash(b)).toBe(filterHash(a))
    expect(filterHash(c)).toBe(filterHash(a))
    expect(stable({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe('{"a":[2,{"c":2,"d":1}],"b":1}')
  })

  it('treats semantically equivalent conditions alike', () => {
    const base = filterHash(g('and', rule('nips', 'all', [29, 42]), rule('open', 'between', [100, 400])))
    // set values in any order, duplicated, as numeric strings; between bounds reversed
    expect(
      filterHash(g('and', rule('nips', 'all', ['42', 29, 29]), rule('open', 'between', [400, 100]))),
    ).toBe(base)
    // a nested group of the same mode flattens; a single-item group unwraps; empty groups vanish
    expect(
      filterHash(
        g(
          'and',
          g('and', rule('nips', 'all', [29, 42])),
          g('or', rule('open', 'between', [100, 400])),
          g('or'),
        ),
      ),
    ).toBe(base)
    // AND vs OR, and a different operator, are different presets
    expect(filterHash(g('or', rule('nips', 'all', [29, 42]), rule('open', 'between', [100, 400])))).not.toBe(
      base,
    )
    expect(filterHash(g('and', rule('nips', 'any', [29, 42]), rule('open', 'between', [100, 400])))).not.toBe(
      base,
    )
  })

  it('normalises whitespace and case in values and field names', () => {
    expect(filterHash(g('and', rule(' host ', 'has', '  Damus  ')))).toBe(
      filterHash(g('and', rule('host', 'has', 'damus'))),
    )
    expect(filterHash(g('and', rule('state', 'in', [' ONLINE', 'stale '])))).toBe(
      filterHash(g('and', rule('state', 'in', ['stale', 'online']))),
    )
    expect(normaliseFilter(g('and'))).toBeNull()
    expect(filterHash(g('or'))).toBe(filterHash(g('and')))
  })

  it('column and card field sets: order and view matter, the name never does', () => {
    expect(setHash(['host', 'open'])).toBe(setHash([' host', 'open', 'open']))
    expect(setHash(['host', 'open'])).not.toBe(setHash(['open', 'host']))
    expect(setHash(['open'], 'cards')).not.toBe(setHash(['open'], 'table'))
    expect(filterHash(g('and'))).toMatch(/^f:[0-9a-f]{14}$/)
  })
})

describe('duplicates are refused', () => {
  const mem = () => {
    const m = new Map<string, string>()
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }
  }
  const keys = COLUMNS.map((c) => c.key)

  it('saving a copy of a built-in or of your own preset returns that preset, flagged, and stores nothing', () => {
    const kv = mem()
    const p = createPresets(kv, relayFields(), keys)
    const fast = p.saveFilter('quick', g('and', rule('open', 'lt', 400), rule('state', 'in', ['online'])))
    expect(fast).toMatchObject({ id: 'fast', builtin: true, duplicate: true })
    const mine = p.saveFilter('mine', g('and', rule('nips', 'all', [1, 11])))
    expect(mine.duplicate).toBeUndefined()
    expect(p.saveFilter('again', g('or', rule('nips', 'all', ['11', 1])))).toMatchObject({
      id: mine.id,
      duplicate: true,
    })
    expect(p.filters().filter((x) => !x.builtin)).toHaveLength(1)
    expect(p.duplicateOf(g('and', rule('nips', 'all', [11, 1])))?.name).toBe('mine')
    // sets: the built-in latency columns under another name; a card set with the same keys is not a duplicate
    const lat = RELAY_COLUMNS.find((c) => c.id === 'latency')!
    expect(p.saveColumns('lat2', [...lat.cols])).toMatchObject({ id: 'latency', duplicate: true })
    expect(p.saveColumns('lat-cards', [...lat.cols], 'cards')?.duplicate).toBeUndefined()
    expect(p.duplicateSetOf([...lat.cols], 'cards')?.name).toBe('lat-cards')
  })

  it('import de-duplication: against built-ins and within the imported document', () => {
    const doc = sanitizePresetsDoc({
      v: 1,
      filters: [
        { id: 'a', name: 'a', filter: g('and', rule('nips', 'all', [50])) }, // = built-in "search · nip-50"
        { id: 'b', name: 'b', filter: g('and', rule('open', 'lt', 99)) },
        { id: 'c', name: 'b copy', filter: g('and', rule('open', 'lt', '99')) }, // = b
      ],
      columns: [
        { id: 'x', name: 'x', cols: ['host', 'operator', 'software', 'cc', 'access'] }, // = built-in "who runs it"
        { id: 'y', name: 'y', cols: ['host', 'open'] },
        { id: 'z', name: 'z', cols: ['host', 'open'], view: 'cards' },
      ],
    })!
    expect(doc.filters.map((p) => p.id)).toEqual(['b'])
    expect(doc.columns.map((p) => p.id)).toEqual(['y', 'z'])
  })
})
