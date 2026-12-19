import { describe, expect, it } from 'vitest'
import { coerceJson, JSON_REGISTRY, jsonDefOf } from './registry'
import { createPrefsStore, EXPORT_KIND } from './store'
import { PRESETS_KEY } from '../table/presets.ts'

const mem = () => {
  const m = new Map<string, string>()
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    m,
  }
}
const doc = {
  v: 1,
  filters: [
    {
      id: 'mine',
      name: 'mine',
      pinned: true,
      filter: { mode: 'and', items: [{ f: 'state', op: 'in', v: ['online', 'stale'] }] },
    },
  ],
  columns: [],
  tables: {
    monitors: {
      filters: [{ id: 'm', name: 'm', filter: { mode: 'and', items: [{ f: 'seen', op: 'gt', v: 2 }] } }],
    },
  },
}

describe('presets in prefs export/import', () => {
  it('registers a validated json entry', () => {
    const d = jsonDefOf('table.presets')!
    expect(d.storageKey).toBe(PRESETS_KEY)
    expect(JSON_REGISTRY).toContain(d)
    expect(coerceJson(d, 'junk')).toBeUndefined()
    expect(jsonDefOf('nope')).toBeUndefined()
  })
  it('exports the stored presets and imports them back, sanitized', () => {
    const a = mem()
    a.setItem(PRESETS_KEY, JSON.stringify(doc))
    const out = JSON.parse(createPrefsStore({ storage: a }).exportJson())
    expect(out.kind).toBe(EXPORT_KIND)
    expect(out.prefs['table.presets'].filters[0].id).toBe('mine')
    expect(out.prefs['table.presets'].tables.monitors.filters[0].id).toBe('m')

    const b = mem()
    out.prefs['table.presets'].filters.push({
      id: 'evil',
      name: 'e',
      filter: { mode: 'and', items: [{ f: 'x', op: 'eval', v: 1 }] },
    })
    const r = createPrefsStore({ storage: b }).importJson(JSON.stringify(out))
    expect(r.applied).toContain('table.presets')
    const stored = JSON.parse(b.m.get(PRESETS_KEY)!)
    // "evil" sanitises to the empty filter, the built-in "all": a duplicate, so the import drops it
    expect(stored.filters.map((p: { id: string }) => p.id)).toEqual(['mine'])
  })
  it('omits missing or broken stored presets and rejects bad imports', () => {
    const a = mem()
    expect(JSON.parse(createPrefsStore({ storage: a }).exportJson()).prefs['table.presets']).toBeUndefined()
    a.setItem(PRESETS_KEY, '{broken')
    expect(JSON.parse(createPrefsStore({ storage: a }).exportJson()).prefs['table.presets']).toBeUndefined()
    const file = JSON.stringify({ kind: EXPORT_KIND, version: 1, prefs: { 'table.presets': { v: 9 } } })
    expect(createPrefsStore({ storage: a }).importJson(file).rejected).toEqual(['table.presets'])
    // no storage: cannot apply
    const ok = JSON.stringify({ kind: EXPORT_KIND, version: 1, prefs: { 'table.presets': doc } })
    expect(createPrefsStore({ storage: null }).importJson(ok).rejected).toEqual(['table.presets'])
    const throwing = {
      ...mem(),
      setItem: () => {
        throw new Error('quota')
      },
    }
    expect(createPrefsStore({ storage: throwing }).importJson(ok).rejected).toEqual(['table.presets'])
  })
})
