import { describe, expect, it } from 'vitest'
import { COLUMNS, relayFields } from './fields.ts'
import { createPresets, DEFAULT_CARD_FIELDS } from './presets.ts'
import { sanitizePresetsDoc } from './presets-doc.ts'
import { decodeState, defaultState, encodeState } from './url-state.ts'

const keys = COLUMNS.map((c) => c.key)
const mem = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }
}

describe('cards field set (separate from the table columns)', () => {
  it('round-trips through the URL, including an empty set, and keeps camelCase sort keys', () => {
    const s = {
      ...defaultState(),
      view: 'cards' as const,
      fields: ['open', 'maxSubs'],
      sort: { key: 'maxSubs', dir: 'desc' as const },
    }
    const back = decodeState(encodeState(s), relayFields(), keys)
    expect(back.fields).toEqual(['open', 'maxSubs'])
    expect(back.cols).toBeNull()
    expect(back.sort).toEqual({ key: 'maxSubs', dir: 'desc' })
    const empty = decodeState(encodeState({ ...s, fields: [] }), relayFields(), keys)
    expect(empty.fields).toEqual([])
    expect(decodeState(new URLSearchParams('fields=evil,open'), relayFields(), keys).fields).toEqual(['open'])
  })

  it('keeps card sets apart from column sets, and saves into the view it came from', () => {
    const p = createPresets(mem(), relayFields(), keys)
    expect(p.columnSets('cards').every((s) => s.view === 'cards')).toBe(true)
    expect(p.columnSets().some((s) => s.view === 'cards')).toBe(false)
    expect(p.columnSets('cards').find((s) => s.id === 'cards-default')!.cols).toEqual(DEFAULT_CARD_FIELDS)
    const saved = p.saveColumns('mine', ['open', 'isp'], 'cards')!
    expect(saved.view).toBe('cards')
    expect(p.columnSets('cards').map((s) => s.id)).toContain(saved.id)
    expect(p.columnSets().map((s) => s.id)).not.toContain(saved.id)
  })

  it('survives export and import (the prefs presets document)', () => {
    const store = mem()
    const p = createPresets(store, relayFields(), keys)
    p.saveColumns('mine', ['open', 'isp'], 'cards')
    p.saveColumns('tbl', ['host', 'open'])
    const doc = sanitizePresetsDoc(JSON.parse(store.getItem('nw.presets.v1')!))!
    expect(doc.columns).toEqual([
      { id: 'mine', name: 'mine', cols: ['open', 'isp'], view: 'cards' },
      { id: 'tbl', name: 'tbl', cols: ['host', 'open'] },
    ])
    // a hostile view value falls back to a table set
    const bad = sanitizePresetsDoc({ v: 1, columns: [{ id: 'x', name: 'x', cols: ['open'], view: 'evil' }] })!
    expect(bad.columns[0]!.view).toBeUndefined()
  })
})
