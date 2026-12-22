import { describe, expect, it, vi } from 'vitest'
import {
  countRules,
  describeRule,
  durationS,
  evalNode,
  globRe,
  sanitizeNode,
  testValue,
  type Group,
} from './query.ts'
import { access, columnByKey, relayFields } from './fields.ts'
import { createEngine } from './engine.ts'
import { decodeState, defaultState, encodeState, MAX_PARAM } from './url-state.ts'
import { BUILTIN_FILTERS, createPresets, PRESETS_KEY } from './presets.ts'
import { COLUMNS, DEFAULT_SORT, defaultRows } from './fields.ts'
import { getSnapshot } from '../data/snapshot.ts'
import type { SnapshotRelay } from '../snapshot/schema.ts'

const relays: SnapshotRelay[] = getSnapshot().relays
const NOW = Math.max(...relays.map((r) => r.lastSeen)) + 60
const fields = relayFields(() => NOW)
const colKeys = COLUMNS.map((c) => c.key)
const eng = createEngine(relays, fields, (r) => `${r.host} ${r.name ?? ''} ${r.software.family ?? ''}`)

describe('query operators', () => {
  it('num', () => {
    expect(testValue('num', 'lt', 5, 4)).toBe(true)
    expect(testValue('num', 'le', 4, 4)).toBe(true)
    expect(testValue('num', 'gt', 4, 4)).toBe(false)
    expect(testValue('num', 'ge', 4, 4)).toBe(true)
    expect(testValue('num', 'eq', 4, 4)).toBe(true)
    expect(testValue('num', 'between', [10, 2], 5)).toBe(true)
    expect(testValue('num', 'between', [2], 5)).toBe(false)
    expect(testValue('num', 'lt', 'x', 1)).toBe(false)
    expect(testValue('num', 'lt', 5, null)).toBe(false)
    expect(testValue('num', 'nope', 5, 1)).toBe(false)
  })
  it('enum, text, bool', () => {
    expect(testValue('enum', 'in', ['A'], 'a')).toBe(true)
    expect(testValue('enum', 'nin', 'a', 'a')).toBe(false)
    expect(testValue('enum', 'x', 'a', 'a')).toBe(false)
    expect(testValue('text', 'has', 'LAY', 'relay')).toBe(true)
    expect(testValue('text', 'pre', 're', 'relay')).toBe(true)
    expect(testValue('text', 'suf', 'ay', 'relay')).toBe(true)
    expect(testValue('text', 'glob', 'r*y', 'relay')).toBe(true)
    expect(testValue('text', 'x', 'r', 'relay')).toBe(false)
    expect(testValue('text', 'has', 'a', undefined)).toBe(false)
    expect(testValue('bool', 'is', 'true', 1)).toBe(true)
    expect(testValue('bool', 'is', false, 0)).toBe(true)
  })
  it('nips and dates', () => {
    expect(testValue('nips', 'all', [1, 11], [1, 11, 42])).toBe(true)
    expect(testValue('nips', 'any', [50, 42], [1, 42])).toBe(true)
    expect(testValue('nips', 'none', 42, [1, 42])).toBe(false)
    expect(testValue('nips', 'x', 42, 'nope')).toBe(false)
    expect(durationS('2d')).toBe(172800)
    expect(durationS('2w')).toBeNull()
    expect(testValue('date', 'within', '1h', 60)).toBe(true)
    expect(testValue('date', 'older', '1h', 60)).toBe(false)
    expect(testValue('date', 'x', '1h', 60)).toBe(false)
    expect(testValue('date', 'within', 'bad', 60)).toBe(false)
  })
  it('glob never runs user regex', () => {
    expect(globRe('a(b').test('a(b')).toBe(true)
    expect(globRe('x'.repeat(200)).source.length).toBeLessThan(80)
  })
  it('groups, sanitize, describe', () => {
    const g: Group = {
      mode: 'or',
      items: [
        { f: 'state', op: 'in', v: ['offline'] },
        { f: 'open', op: 'lt', v: 1e9 },
      ],
    }
    expect(evalNode(g, relays[0]!, fields)).toBe(true)
    expect(evalNode({ mode: 'and', items: [] }, relays[0]!, fields)).toBe(true)
    expect(evalNode({ f: 'zzz', op: 'in', v: 1 }, relays[0]!, fields)).toBe(false)
    expect(countRules(g)).toBe(2)
    expect(
      sanitizeNode({ items: [{ f: 'state', op: 'in', v: ['x'] }, { f: 'evil', op: 'in' }, 3] }, fields),
    ).toEqual({
      mode: 'and',
      items: [{ f: 'state', op: 'in', v: ['x'] }],
    })
    expect(sanitizeNode(null, fields)).toBeNull()
    expect(sanitizeNode({ f: 'host', op: 'has', v: 'x'.repeat(500) }, fields)).toMatchObject({
      v: 'x'.repeat(128),
    })
    let deep: unknown = { f: 'host', op: 'has', v: 'a' }
    for (let i = 0; i < 8; i++) deep = { items: [deep] }
    expect(JSON.stringify(sanitizeNode(deep, fields))).not.toContain('host')
    expect(describeRule({ f: 'nips', op: 'all', v: [1, 2] })).toBe('nips all 1, 2')
  })
})

describe('fields', () => {
  it('derive values', () => {
    const r = relays[0]!
    for (const fd of Object.values(fields)) fd.get(r)
    for (const fd of Object.values(fields)) fd.options?.(relays)
    expect(['open', 'auth', 'paid']).toContain(access(r))
    expect(access({ ...r, requirements: { ...r.requirements, payment: true } })).toBe('paid')
    expect(access({ ...r, requirements: { ...r.requirements, payment: false, auth: true } })).toBe('auth')
    expect(columnByKey('host')?.label).toBe('relay')
    const nulls = { ...r, name: null, cc: null, software: { url: null, family: null, version: null } }
    expect(fields.name!.get(nulls)).toBe('')
    expect(fields.software!.get(nulls)).toBe('unknown')
    expect(fields.version!.get(nulls)).toBe('')
    expect(fields.cc!.get(nulls)).toBe('—')
    expect(relayFields().last!.get(r)).toBeTypeOf('number')
  })
})

describe('engine', () => {
  it('indexes only the requested fields, once per revision, and still exposes the full index', () => {
    const getNetwork = vi.fn(fields.network!.get)
    const table = createEngine(
      relays,
      { ...fields, network: { ...fields.network!, get: getNetwork } },
      (r) => r.host,
    )
    table.run({ filter: { mode: 'and', items: [{ f: 'state', op: 'in', v: ['online'] }] } })
    expect(getNetwork).not.toHaveBeenCalled()
    expect(table.index().has('network')).toBe(true)
    table.index()
    expect(getNetwork).toHaveBeenCalledTimes(relays.length)
    table.setRows([{ ...relays[0]!, network: 'tor' }])
    expect(getNetwork).toHaveBeenCalledTimes(relays.length)
    expect(table.index().get('network')!.get('tor')).toEqual(new Set([0]))
    expect(getNetwork).toHaveBeenCalledTimes(relays.length + 1)
  })
  it('filters through the index and agrees with a full scan', () => {
    const f: Group = {
      mode: 'and',
      items: [
        { f: 'state', op: 'in', v: ['online'] },
        { f: 'paid', op: 'is', v: false },
      ],
    }
    const viaEngine = eng.run({ filter: f })
    const scan = relays.filter((r) => evalNode(f, r, fields))
    expect(viaEngine).toEqual(scan)
    expect(eng.index().get('state')!.size).toBeGreaterThan(0)
    expect(eng.run({ filter: { mode: 'or', items: f.items } }).length).toBeGreaterThanOrEqual(
      viaEngine.length,
    )
  })
  it('searches and sorts stably with nulls last', () => {
    const host = relays[3]!.host
    expect(eng.run({ search: host.slice(0, 6) }).some((r) => r.host === host)).toBe(true)
    const asc = eng.run({ sort: { key: 'open', dir: 'asc' } })
    const vals = asc.map((r) => r.rtt.open).filter((v): v is number => v !== null)
    expect(vals).toEqual([...vals].sort((a, b) => a - b))
    const desc = eng.run({ sort: { key: 'host', dir: 'desc' } })
    expect(desc[0]!.host.localeCompare(desc.at(-1)!.host)).toBeGreaterThanOrEqual(0)
    expect(eng.run({ sort: { key: 'nips', dir: 'asc' } }).length).toBe(relays.length)
    expect(eng.run({ sort: { key: 'missing', dir: 'asc' } })).toEqual(relays)
    const withNull = [...relays.slice(0, 3), { ...relays[0]!, rtt: { open: null, read: null, write: null } }]
    const e2 = createEngine(withNull, fields, (r) => r.host)
    expect(e2.run({ sort: { key: 'open', dir: 'desc' } }).at(-1)!.rtt.open).toBeNull()
    e2.setRows(relays.slice(0, 2))
    expect(e2.rows().length).toBe(2)
  })
  it('filters 10k rows within a frame budget', () => {
    const big = Array.from({ length: 10_000 }, (_, i) => relays[i % relays.length]!)
    const e = createEngine(big, fields, (r) => r.host)
    const t = performance.now()
    e.run({
      filter: {
        mode: 'and',
        items: [
          { f: 'state', op: 'in', v: ['online'] },
          { f: 'open', op: 'lt', v: 500 },
        ],
      },
    })
    expect(performance.now() - t).toBeLessThan(60) // < 16 ms target on CI hardware; generous here
  })
})

describe('url state', () => {
  it('round-trips', () => {
    const s = {
      ...defaultState(),
      filter: { mode: 'or' as const, items: [{ f: 'host', op: 'has', v: 'é' }] },
      sort: { key: 'open', dir: 'desc' as const },
      cols: ['host', 'open'],
      view: 'cards' as const,
      preset: 'fast',
      q: 'x',
    }
    expect(decodeState(encodeState(s), fields, colKeys)).toEqual(s)
    expect(encodeState(defaultState()).toString()).toBe('')
  })
  it('rejects junk', () => {
    const p = new URLSearchParams({
      f: '!!!',
      sort: 'evil:asc',
      cols: 'nope',
      view: 'x',
      preset: '../x',
      q: 'y'.repeat(300),
    })
    const s = decodeState(p, fields, colKeys)
    expect(s.filter.items).toEqual([])
    expect(s.sort).toBeNull()
    expect(s.cols).toBeNull()
    expect(s.view).toBe('table')
    expect(s.preset).toBeNull()
    expect(s.q.length).toBe(128)
    expect(decodeState(new URLSearchParams({ q: 'z'.repeat(MAX_PARAM + 1) }), fields, colKeys).q).toBe('')
  })
})

describe('presets', () => {
  const mem = () => {
    const m = new Map<string, string>()
    return {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      m,
    }
  }
  it('save, rename, reorder, pin, remove, persist', () => {
    const kv = mem()
    const p = createPresets(kv, fields, colKeys)
    const a = p.saveFilter('My Fast', { mode: 'and', items: [{ f: 'open', op: 'lt', v: 100 }] })
    const b = p.saveFilter('My Fast', { mode: 'and', items: [{ f: 'read', op: 'lt', v: 50 }] })
    expect(b.id).toBe('my-fast-2')
    // same content as the built-in "all": refused, that preset comes back flagged
    expect(p.saveFilter('everything', { mode: 'and', items: [] })).toMatchObject({
      id: 'all',
      duplicate: true,
    })
    p.rename(a.id, '  renamed ')
    p.move(b.id, -1)
    p.move(b.id, -5)
    p.pin(a.id, false)
    expect(
      p
        .filters()
        .slice(BUILTIN_FILTERS.length)
        .map((x) => x.id),
    ).toEqual(['my-fast-2', 'my-fast'])
    expect(p.pinned().some((x) => x.id === a.id)).toBe(false)
    const c = p.saveColumns('lat', ['host', 'open', 'bogus'])
    expect(c?.cols).toEqual(['host', 'open'])
    expect(p.saveColumns('none', ['bogus'])).toBeNull()
    p.rename(c!.id, 'latency 2')
    const again = createPresets(kv, fields, colKeys)
    expect(again.filters().find((x) => x.id === a.id)?.name).toBe('renamed')
    expect(again.columnSets().at(-1)?.name).toBe('latency 2')
    again.remove(a.id)
    again.remove(c!.id)
    again._reload()
    expect(again.filters().some((x) => x.id === a.id)).toBe(false)
  })
  it('pins and unpins built-ins, persisted without touching the shared constants', () => {
    const kv = mem()
    const p = createPresets(kv, fields, colKeys)
    p.pin('paid', false)
    p.pin('fast', false)
    p.pin('fast', false)
    const off = (x: typeof p) =>
      x
        .filters()
        .filter((f) => !f.pinned)
        .map((f) => f.id)
    expect(off(p)).toEqual(['fast', 'paid'])
    expect(p.pinned().map((f) => f.id)).not.toContain('paid')
    expect(BUILTIN_FILTERS.every((f) => f.pinned)).toBe(true)
    const again = createPresets(kv, fields, colKeys)
    expect(off(again)).toEqual(['fast', 'paid'])
    // another save keeps the choice; pinning both again leaves nothing behind
    again.saveFilter('mine', { mode: 'and', items: [{ f: 'open', op: 'lt', v: 7 }] })
    expect(off(createPresets(kv, fields, colKeys))).toEqual(['fast', 'paid'])
    again.pin('paid', true)
    again.pin('fast', true)
    expect(JSON.parse(kv.m.get(PRESETS_KEY)!)).not.toHaveProperty('unpinned')
    expect(off(createPresets(kv, fields, colKeys))).toEqual([])
  })
  it('export and import through a URL, sanitized', () => {
    const p = createPresets(mem(), fields, colKeys)
    const url = p.exportUrl('fast', 'https://example.test/relays/')!
    const imported = p.importParam(new URL(url).searchParams.get('import'))
    // the mockup's fast preset: online and open under 400 ms; importing it back matches the built-in
    expect(imported?.filter.items[1]).toEqual({ f: 'open', op: 'lt', v: 400 })
    expect(imported).toMatchObject({ id: 'fast', duplicate: true })
    expect(p.exportUrl('nope', 'https://example.test/')).toBeNull()
    expect(p.importParam('{bad')).toBeNull()
    expect(p.importParam(JSON.stringify({ filter: { f: 'x' } }))).toBeNull()
    expect(p.importParam(null)).toBeNull()
    expect(p.importParam(JSON.stringify({ filter: { items: [{ f: 'open', op: 'lt', v: 9 }] } }))?.name).toBe(
      'imported',
    )
  })
  it('survives corrupt or foreign storage', () => {
    const kv = mem()
    kv.setItem(PRESETS_KEY, '{nope')
    expect(createPresets(kv, fields, colKeys).filters().length).toBe(BUILTIN_FILTERS.length)
    kv.setItem(PRESETS_KEY, JSON.stringify({ v: 9 }))
    expect(createPresets(kv, fields, colKeys).filters().length).toBe(BUILTIN_FILTERS.length)
    kv.setItem(
      PRESETS_KEY,
      JSON.stringify({
        v: 1,
        filters: [
          { id: 'X Y', name: '', filter: { items: [{ f: 'open', op: 'lt', v: 5 }] } },
          { id: 'z', filter: 5 },
        ],
        columns: [{ id: 'c', name: 'c', cols: ['bogus'] }],
      }),
    )
    const p = createPresets(kv, fields, colKeys)
    expect(p.filters().at(-1)).toMatchObject({ id: 'x-y', name: 'untitled' })
    expect(p.columnSets().length).toBe(3)
    expect(createPresets(null, fields, colKeys).filters().length).toBe(BUILTIN_FILTERS.length)
  })
})

import { toRow, toRows } from './row.ts'
describe('row sanitizer', () => {
  it('normalises twin rows and drops junk', () => {
    const r = toRow({
      url: 'wss://abc.onion/',
      state: 'weird',
      rtt: { open: 5, read: 'x' },
      nips: [1, -1, 1.5, 11],
      software: { family: 'strfry' },
    })!
    expect(r).toMatchObject({
      host: 'abc.onion',
      network: 'tor',
      state: 'offline',
      nips: [1, 11],
      rtt: { open: 5, read: null },
    })
    expect(toRow({ url: 'wss://x.i2p' })!.network).toBe('i2p')
    expect(toRow({ url: 'wss://x.loki' })!.network).toBe('loki')
    expect(toRow({ url: 'wss://a.b', state: 'online', requirements: { payment: true } })).toMatchObject({
      network: 'clearnet',
      requirements: { payment: true, auth: false },
    })
    expect(toRow({ url: 'https://x' })).toBeNull()
    expect(toRow({ url: 'ws://[bad' })).toBeNull()
    expect(toRow(null)).toBeNull()
    expect(toRows([{ url: 'wss://a.b' }, 1])).toHaveLength(1)
    expect(toRows('nope')).toEqual([])
    expect(toRow({ url: 'wss://a.b', geo: [52.5, 13.4] })!.geo).toEqual([52.5, 13.4])
    expect(toRow({ url: 'wss://a.b', geo: [95, 13] })!.geo).toBeNull()
    expect(toRow({ url: 'wss://a.b', geo: ['52', 13] })!.geo).toBeNull()
    expect(toRow({ url: 'wss://a.b' })!.geo).toBeNull()
    for (const s of relays) expect(toRow(s)).toEqual(toRow(toRow(s)))
  })
})

describe('the default sort', () => {
  it('last seen descending is the newest first, and matches the static page order (ties keep the data order)', () => {
    const at = [5, 9, 9, 1]
    const data = at.map((lastSeen, i) => ({
      ...relays[0]!,
      url: `wss://t${i}`,
      state: i === 3 ? ('offline' as const) : ('online' as const),
      lastSeen,
    }))
    const ran = createEngine(data, relayFields(), () => '').run({ sort: { ...DEFAULT_SORT } })
    expect(ran.map((r) => r.url)).toEqual(['wss://t1', 'wss://t2', 'wss://t0', 'wss://t3'])
    expect(defaultRows(data).map((r) => r.url)).toEqual(['wss://t1', 'wss://t2', 'wss://t0'])
  })
})
