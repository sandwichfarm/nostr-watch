import { describe, expect, it } from 'vitest'
import { createEngine } from './engine.ts'
import { monitorsSpec, operatorsSpec, softwareSpec, SPECS, toMonitorRows } from './others.ts'
import { createPresets, PRESETS_KEY, RELAY_FILTERS } from './presets.ts'
import { sanitizePresetsDoc } from './presets-doc.ts'
import { relayFields, COLUMNS } from './fields.ts'

const pk = (c: string) => c.repeat(64)
const NOW = 1_000_000
const mon = (o: Record<string, unknown> = {}) => ({
  pubkey: pk('a'),
  path: '/monitors/npub1abc/',
  name: 'alpha',
  nostrwatch: true,
  frequency: 3600,
  checks: ['open', 'read'],
  networks: ['clearnet'],
  relaysSeen: 10,
  lastReport: NOW - 120,
  ...o,
})

const mem = () => {
  const m = new Map<string, string>()
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    raw: m,
  }
}

describe('monitors spec', () => {
  const spec = monitorsSpec(() => NOW)
  it('sanitizes rows and drops unusable ones', () => {
    const rows = toMonitorRows([
      mon(),
      mon({ pubkey: 'nope' }),
      mon({ path: 'https://evil.example/' }),
      mon({ path: '/relays/x/' }),
      null,
      mon({
        pubkey: pk('b'),
        name: null,
        frequency: 'x',
        checks: [1, 'w'],
        relaysSeen: -0,
        lastReport: null,
      }),
    ])
    expect(rows).toHaveLength(2)
    expect(rows[1]).toMatchObject({ name: null, frequency: null, checks: ['w'], lastReport: null })
    expect(toMonitorRows('nope')).toEqual([])
  })
  it('knows which monitors publish a location', () => {
    const rows = toMonitorRows([
      mon({ geo: [52.3, 4.9] }),
      mon({ geo: null }),
      mon({ geo: [1] }),
      mon({ geo: ['x', 2] }),
      mon(),
    ])
    expect(rows.map((r) => r.located)).toEqual([true, false, false, false, false])
  })
  it('renders cells and titles', () => {
    const [a, b] = spec.toRows([
      mon(),
      mon({ pubkey: pk('b'), name: null, frequency: null, lastReport: null }),
    ])
    expect(spec.title(a!)).toBe('alpha')
    expect(spec.title(b!)).toBe(`${'b'.repeat(12)}…`)
    expect(spec.path(a!)).toBe('/monitors/npub1abc/')
    expect(spec.cell(a!, 'frequency')).toBe('3600s')
    expect(spec.cell(b!, 'frequency')).toBe('—')
    expect(spec.cell(a!, 'checks')).toBe('open · read')
    expect(spec.cell(a!, 'networks')).toBe('clearnet')
    expect(spec.cell(a!, 'seen')).toBe('10')
    expect(spec.cell(a!, 'report')).toBe('2m')
    expect(spec.cell(b!, 'report')).toBe('—')
    expect(spec.cell(a!, 'monitor')).toBe('')
    const late = spec.toRows([mon({ lastReport: NOW - 7200 }), mon({ lastReport: NOW - 172800 })])
    expect(late.map((r) => spec.cell(r, 'report'))).toEqual(['2h', '2d'])
  })
  it('filters and sorts on the engine with the built-in presets', () => {
    const rows = spec.toRows([
      mon(),
      mon({ pubkey: pk('b'), name: 'beta', nostrwatch: false, relaysSeen: 50, lastReport: NOW - 7200 }),
    ])
    const e = createEngine(rows, spec.fields, spec.text)
    const active = spec.filters.find((p) => p.id === 'active')!.filter
    expect(e.run({ filter: active }).map((r) => r.name)).toEqual(['alpha'])
    const official = spec.filters.find((p) => p.id === 'official')!.filter
    expect(e.run({ filter: official }).map((r) => r.name)).toEqual(['alpha'])
    expect(e.run({ sort: { key: 'seen', dir: 'desc' } }).map((r) => r.name)).toEqual(['beta', 'alpha'])
    expect(e.run({ search: 'bet' }).map((r) => r.name)).toEqual(['beta'])
    expect(e.run({ filter: { mode: 'and', items: [{ f: 'checks', op: 'has', v: 'read' }] } })).toHaveLength(2)
    expect(e.run({ filter: { mode: 'and', items: [{ f: 'networks', op: 'has', v: 'tor' }] } })).toHaveLength(
      0,
    )
    expect(e.run({ filter: { mode: 'and', items: [{ f: 'frequency', op: 'ge', v: 60 }] } })).toHaveLength(2)
    expect(spec.fields.monitor!.get(rows[0]!)).toBe('alpha')
  })
  it('default spec clock works', () => {
    expect(monitorsSpec().fields.report!.get(toMonitorRows([mon({ lastReport: null })])[0]!)).toBeNull()
  })
})

describe('operators spec', () => {
  const spec = operatorsSpec()
  it('sanitizes, renders and filters', () => {
    const rows = spec.toRows([
      { pubkey: pk('c'), path: '/operators/npub1c/', name: 'carol', relays: ['wss://a', 'wss://b'] },
      { pubkey: pk('d'), path: '/operators/npub1d/', name: null, relays: 'x' },
      { pubkey: pk('e'), path: '/elsewhere/' },
    ])
    expect(rows).toHaveLength(2)
    expect(spec.title(rows[1]!)).toBe(`${'d'.repeat(12)}…`)
    expect(spec.cell(rows[0]!, 'relays')).toBe('2')
    expect(spec.cell(rows[0]!, 'operator')).toBe('')
    const e = createEngine(rows, spec.fields, spec.text)
    expect(e.run({ filter: spec.filters[1]!.filter }).map((r) => r.name)).toEqual(['carol'])
    expect(e.run({ filter: { mode: 'and', items: [{ f: 'named', op: 'is', v: false }] } })).toHaveLength(1)
    expect(spec.fields.operator!.get(rows[1]!)).toBe(pk('d'))
    expect(spec.path(rows[0]!)).toBe('/operators/npub1c/')
  })
  it('takes an avatar only from the site’s own copies', () => {
    const own = '/relay-media/0123456789abcdef-icon.webp'
    const avatarOf = (avatar: unknown) =>
      spec.toRows([{ pubkey: pk('c'), path: '/operators/npub1c/', relays: [], avatar }])[0]!.avatar
    expect(avatarOf(own)).toBe(own)
    for (const bad of [
      'https://img.example/a.png',
      `//evil.example${own}`,
      '/relay-media/../x.webp',
      1,
      undefined,
    ])
      expect(avatarOf(bad), String(bad)).toBeNull()
  })
  it('shows a base nip-05 (_@domain) as the domain, and searches the claim', () => {
    const rows = spec.toRows([
      { pubkey: pk('c'), path: '/operators/npub1c/', name: 'c', nip05: '_@example.com', relays: [] },
      { pubkey: pk('d'), path: '/operators/npub1d/', name: 'd', nip05: 'dan@example.org', relays: [] },
      { pubkey: pk('e'), path: '/operators/npub1e/', name: 'e', relays: [] },
    ])
    expect(rows.map((r) => spec.cell(r, 'nip05'))).toEqual(['example.com', 'dan@example.org', ''])
    expect(
      createEngine(rows, spec.fields, spec.text)
        .run({ search: '_@example' })
        .map((r) => r.name),
    ).toEqual(['c'])
  })
})

describe('operators rows', () => {
  const spec = operatorsSpec()
  it('carries the list columns from the twin, sanitized', () => {
    const [r] = spec.toRows([
      {
        pubkey: pk('c'),
        path: '/operators/npub1c/',
        name: 'carol',
        nip05: 'carol@example.com',
        relays: ['wss://a', 'wss://b', 'wss://c'],
        online: 2,
        software: [['strfry', 2], ['haven', 1], ['bad'], [7, 1]],
        countries: ['US', 'de'],
        hosting: [['Hetzner', 3]],
      },
    ])
    expect(r).toMatchObject({
      nip05: 'carol@example.com',
      relays: 3,
      online: 2,
      software: [
        ['strfry', 2],
        ['haven', 1],
      ],
      countries: ['us', 'de'],
      hosting: [['Hetzner', 3]],
    })
    expect(spec.cell(r!, 'online')).toBe('2')
    expect(spec.cell(r!, 'software')).toBe('strfry · haven')
    expect(spec.cell(r!, 'countries')).toBe('us de')
    expect(spec.cell(r!, 'hosting')).toBe('Hetzner')
    expect(spec.cell(r!, 'nip05')).toBe('carol@example.com')
    expect(spec.fields.countries!.get(r!)).toBe(2)
    expect(spec.fields.nip05!.get(r!)).toBe(true)
    // missing columns read as empty, never invented
    const [bare] = spec.toRows([{ pubkey: pk('d'), path: '/operators/npub1d/', relays: [] }])
    expect(bare).toMatchObject({ nip05: null, online: 0, software: [], countries: [], hosting: [] })
    expect(spec.cell(bare!, 'nip05')).toBe('')
  })
})

describe('software spec', () => {
  const spec = softwareSpec()
  it('sanitizes, renders and filters', () => {
    const rows = spec.toRows([
      {
        family: 'strfry',
        path: '/software/strfry/',
        url: 'https://x',
        relays: 40,
        versions: { '1': 3, '2': 1 },
        online: 30,
        operators: 7,
        top: '1',
        spread: [3, 1, 'x', null],
      },
      { family: 'nostr-rs-relay', path: '/software/nostr-rs-relay/', url: null, relays: 5, versions: [] },
      { family: '', path: '/software/x/' },
    ])
    expect(rows).toHaveLength(2)
    expect(rows[1]!.versions).toBe(0)
    expect(spec.cell(rows[0]!, 'versions')).toBe('2')
    expect(spec.cell(rows[0]!, 'relays')).toBe('40')
    expect(spec.cell(rows[0]!, 'software')).toBe('')
    expect(spec.cell(rows[0]!, 'online')).toBe('75%')
    expect(spec.cell(rows[0]!, 'operators')).toBe('7')
    expect(rows[0]).toMatchObject({ online: 30, operators: 7, top: '1', spread: [3, 1] })
    // missing derived columns read as empty, never invented
    expect(rows[1]).toMatchObject({ online: 0, operators: 0, top: null, spread: [] })
    expect(spec.cell({ ...rows[1]!, relays: 0 }, 'online')).toBe('—')
    expect(spec.title(rows[0]!)).toBe('strfry')
    expect(spec.path(rows[0]!)).toBe('/software/strfry/')
    expect(spec.fields.software!.options!(rows)).toEqual(['nostr-rs-relay', 'strfry'])
    const e = createEngine(rows, spec.fields, spec.text)
    expect(e.run({ filter: spec.filters[1]!.filter }).map((r) => r.family)).toEqual(['strfry'])
    expect(
      e.run({ filter: { mode: 'and', items: [{ f: 'software', op: 'in', v: ['strfry'] }] } }),
    ).toHaveLength(1)
  })
})

describe('namespaced presets', () => {
  it('keeps relays at the top level and other tables under tables[ns]', () => {
    const s = mem()
    const rf = relayFields()
    const rel = createPresets(s, rf, ['host', 'state'])
    rel.saveFilter('mine', { mode: 'and', items: [{ f: 'state', op: 'in', v: ['online', 'stale'] }] })
    const m = monitorsSpec()
    const mp = createPresets(s, m.fields, ['monitor', 'seen'], {
      ns: 'monitors',
      filters: m.filters,
      columns: m.columnSets,
    })
    mp.saveFilter('busy', { mode: 'and', items: [{ f: 'seen', op: 'gt', v: 5 }] })
    mp.saveColumns('tiny', ['monitor', 'bogus'])
    const doc = JSON.parse(s.raw.get(PRESETS_KEY)!)
    expect(doc.filters.map((p: { id: string }) => p.id)).toEqual(['mine'])
    expect(doc.tables.monitors.filters[0].id).toBe('busy')
    expect(doc.tables.monitors.columns[0].cols).toEqual(['monitor'])
    // reloading either table sees only its own presets; relays built-ins only for relays
    const again = createPresets(s, m.fields, ['monitor', 'seen'], { ns: 'monitors', filters: m.filters })
    expect(again.filters().map((p) => p.id)).toEqual(['all', 'active', 'official', 'busy'])
    expect(createPresets(s, rf, ['host']).filters().length).toBe(RELAY_FILTERS.length + 1)
    // an unknown or invalid ns falls back to relays; a fresh ns with no built-ins is empty
    expect(createPresets(s, rf, ['host'], { ns: 'BAD NS' }).filters().length).toBe(RELAY_FILTERS.length + 1)
    expect(createPresets(s, m.fields, ['monitor'], { ns: 'operators' }).filters()).toEqual([])
  })
  it('survives broken storage', () => {
    const bad = {
      getItem: () => '{nope',
      setItem: () => {
        throw new Error('quota')
      },
    }
    const p = createPresets(bad, relayFields(), ['host'], { ns: 'software' })
    expect(p.filters()).toEqual([])
    expect(() => p.saveFilter('x', { mode: 'and', items: [] })).not.toThrow()
  })
})

describe('sanitizePresetsDoc', () => {
  it('dedupes ids within a section and against built-ins', () => {
    const f = (v: number) => ({ mode: 'and', items: [{ f: 'open', op: 'lt', v }] })
    const out = sanitizePresetsDoc({
      v: 1,
      filters: [
        { id: 'online', name: 'a', filter: f(1) },
        { id: 'x', name: 'b', filter: f(2) },
        { id: 'x', name: 'c', filter: f(3) },
      ],
      columns: [{ id: 'default', name: 'd', cols: ['host'] }],
    })!
    expect(out.filters.map((p) => p.id)).toEqual(['online-2', 'x', 'x-2'])
    expect(out.columns[0]!.id).toBe('default-2')
  })

  it('keeps the unpinned built-ins of each table, and only those', () => {
    const id = SPECS.monitors!().filters[0]!.id
    const out = sanitizePresetsDoc({
      v: 1,
      unpinned: ['paid', 'paid', 'evil', 5],
      tables: { monitors: { unpinned: [id, 'paid'] }, software: { unpinned: 'junk' } },
    })!
    expect(out.unpinned).toEqual(['paid'])
    expect(out.tables).toEqual({ monitors: { filters: [], columns: [], unpinned: [id] } })
  })

  it('validates every section against its table', () => {
    const out = sanitizePresetsDoc({
      v: 1,
      filters: [
        { id: 'ok', name: 'ok', filter: { mode: 'and', items: [{ f: 'state', op: 'in', v: ['offline'] }] } },
        { id: 'bad', name: 'bad', filter: { mode: 'and', items: [{ f: 'nope', op: 'in', v: [] }] } },
        // same content as "ok" with its values reordered: a duplicate, dropped
        {
          id: 'ok2',
          name: 'ok2',
          filter: { mode: 'and', items: [{ f: 'state', op: 'in', v: [' Offline '] }] },
        },
        { id: 'x', name: 'x', filter: 'junk' },
      ],
      columns: [
        { id: 'c', name: 'c', cols: ['host', 'evil', 'host'] },
        { id: 'd', cols: ['zzz'] },
      ],
      tables: {
        monitors: {
          filters: [{ id: 'm', name: 'm', filter: { mode: 'or', items: [{ f: 'seen', op: 'gt', v: 1 }] } }],
        },
        software: { filters: [], columns: [] },
        hacker: { filters: [{ id: 'h', filter: { mode: 'and', items: [] } }] },
      },
    })!
    // "bad" loses its unknown field and becomes the empty filter: the built-in "all", so it is dropped too
    expect(out.filters.map((p) => p.id)).toEqual(['ok'])
    expect(out.columns).toEqual([{ id: 'c', name: 'c', cols: ['host'] }])
    expect(Object.keys(out.tables)).toEqual(['monitors'])
    expect(sanitizePresetsDoc(null)).toBeUndefined()
    expect(sanitizePresetsDoc([])).toBeUndefined()
    expect(sanitizePresetsDoc({ v: 2 })).toBeUndefined()
    expect(sanitizePresetsDoc({ v: 1 })).toEqual({ v: 1, filters: [], columns: [], tables: {} })
    expect(COLUMNS.length).toBeGreaterThan(0)
    expect(Object.keys(SPECS)).toEqual(['monitors', 'operators', 'software'])
  })
})
