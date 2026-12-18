import { describe, expect, it } from 'vitest'
import {
  COLUMNS,
  COLUMN_GROUPS,
  DEFAULT_COLUMNS,
  MOBILE_COLUMNS,
  columnByKey,
  relayFields,
} from './fields.ts'
import { toRow, type RelayRow } from './row.ts'
import { createEngine } from './engine.ts'

const base = toRow({
  url: 'wss://r.example/',
  state: 'online',
  rtt: { open: 100, read: 200, write: null },
  requirements: { auth: false, payment: true, pow: false, writes: true },
  nips: [1, 11],
  lastSeen: 1_700_000_000,
})!

describe('relay field registry', () => {
  it('has one filter/sort field per column, unique keys, and every group is populated', () => {
    const fields = relayFields()
    const keys = COLUMNS.map((c) => c.key)
    expect(new Set(keys).size).toBe(keys.length)
    for (const k of keys) expect(fields[k], k).toBeDefined()
    for (const g of COLUMN_GROUPS) expect(g.columns.length, g.key).toBeGreaterThan(0)
    expect(COLUMN_GROUPS.flatMap((g) => g.columns).length).toBe(COLUMNS.length)
    for (const k of [...DEFAULT_COLUMNS, ...MOBILE_COLUMNS]) expect(columnByKey(k), k).toBeDefined()
    // the old GUI offered ~50 columns; the picker used to offer 13
    expect(COLUMNS.length).toBeGreaterThanOrEqual(45)
  })

  it('formats present values and returns null (the honest empty state) when a source lacks them', () => {
    const fmt = (k: string, r: RelayRow) => columnByKey(k)!.fmt!(r)
    expect(fmt('maxSubs', base)).toBeNull()
    expect(fmt('nip11', base)).toBeNull()
    expect(fmt('paid', base)).toBe('yes')
    expect(fmt('rtt', base)).toBe('150')
    const rich = toRow({
      ...base,
      isp: 'Hetzner',
      info: { nip11: true, limits: { subs: 20 }, fees: { admission: '21 sats' }, icon: true, errors: 0 },
    })!
    expect(fmt('maxSubs', rich)).toBe('20')
    expect(fmt('feeAdmission', rich)).toBe('21 sats')
    expect(fmt('isp', rich)).toBe('Hetzner')
    expect(fmt('nip11Valid', rich)).toBe('yes')
    expect(fmt('banner', rich)).toBe('no')
  })

  it('sorts and filters the new columns through the engine', () => {
    const rows = [20, null, 5].map(
      (subs, i) =>
        toRow({
          ...base,
          host: null,
          url: `wss://r${i}.example/`,
          info: subs == null ? null : { nip11: true, limits: { subs } },
        })!,
    )
    const e = createEngine(rows, relayFields(), (r) => r.host)
    expect(e.run({ sort: { key: 'maxSubs', dir: 'asc' } }).map((r) => r.info?.limits?.subs ?? null)).toEqual([
      5,
      20,
      null,
    ])
    const hit = e.run({ filter: { mode: 'and', items: [{ f: 'maxSubs', op: 'ge', v: 10 }] } })
    expect(hit.map((r) => r.host)).toEqual(['r0.example'])
    const unknown = e.run({ filter: { mode: 'and', items: [{ f: 'nip11', op: 'in', v: ['—'] }] } })
    expect(unknown.map((r) => r.host)).toEqual(['r1.example'])
  })
})

describe('toRow: extra fields are sanitised', () => {
  it('drops malformed info parts and keeps the valid ones', () => {
    const r = toRow({
      ...base,
      reportsN: 3,
      monitor: 'monitor',
      info: { nip11: true, errors: -1, icon: 'yes', limits: { subs: 1.5, tags: 100 }, geohash: 'not!hash' },
    })!
    expect(r.reportsN).toBe(3)
    expect(r.info).toEqual({ nip11: true, limits: { tags: 100 } })
    expect(toRow({ ...base, info: 'x' })!.info).toBeNull()
  })
})
