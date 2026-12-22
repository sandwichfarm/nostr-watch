// Monitors, operators and software tables (M6.8): row shapes, sanitizers, fields, columns and built-in
// presets. Same engine and query language as the relays table; table/ stays independent of snapshot/.
import { nip05Display } from '../domain/nip05.ts'
import { emptyFilter } from './query.ts'
import { media } from './row.ts'
import type { Column, Field } from './fields.ts'
import type { ColumnPreset, FilterPreset } from './presets.ts'

export type MonitorRow = {
  pubkey: string
  name: string | null
  path: string
  nostrwatch: boolean
  frequency: number | null
  checks: string[]
  networks: string[]
  relaysSeen: number
  /** a monitor outside the build's set: how many relays it currently reports (counted at build); null unknown */
  relaysReported: number | null
  lastReport: number | null
  /** it publishes a location (a geohash), so the monitors map can place it */
  located: boolean
}
export type OperatorRow = {
  pubkey: string
  name: string | null
  path: string
  /** the profile's claimed NIP-05 (never verified here) */
  nip05: string | null
  /** the site's copy of the profile picture (scripts/relay-media.ts): a served path only */
  avatar: string | null
  relays: number
  online: number
  /** software family → relays, most first */
  software: [string, number][]
  countries: string[]
  hosting: [string, number][]
}
export type SoftwareRow = {
  family: string
  url: string | null
  path: string
  relays: number
  versions: number
  /** relays running it that are online */
  online: number
  /** distinct operators */
  operators: number
  /** the most deployed version */
  top: string | null
  /** the top six version counts, most first (the spread bars) */
  spread: number[]
}

/** One table: everything the generic island needs. */
export type TableSpec<R> = {
  id: 'monitors' | 'operators' | 'software'
  label: string
  toRows: (raw: unknown) => R[]
  fields: Record<string, Field<R>>
  columns: Column[]
  defaultCols: string[]
  /** free-text search haystack */
  text: (r: R) => string
  /** the column that links to the row's page */
  linkCol: string
  title: (r: R) => string
  path: (r: R) => string
  cell: (r: R, key: string) => string
  filters: FilterPreset[]
  columnSets: ColumnPreset[]
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const str = (v: unknown, max = 256): string | null => (typeof v === 'string' && v ? v.slice(0, max) : null)
const hex64 = (v: unknown): string | null => (typeof v === 'string' && /^[0-9a-f]{64}$/.test(v) ? v : null)
/** Same-origin absolute path to one of our section pages; anything else is dropped. */
const sitePath = (v: unknown, section: string): string | null => {
  const s = str(v, 256)
  return s && new RegExp(`^/${section}/[a-z0-9-]+/$`).test(s) ? s : null
}
const strList = (v: unknown, max = 32): string[] =>
  Array.isArray(v) ? v.flatMap((x) => (typeof x === 'string' && x ? [x.slice(0, 32)] : [])).slice(0, max) : []
/** `[label, count][]` from untrusted JSON: strings and finite counts only, at most 64 entries */
const tallyList = (v: unknown): [string, number][] =>
  Array.isArray(v)
    ? v
        .flatMap((x): [string, number][] =>
          Array.isArray(x) && typeof x[0] === 'string' && x[0] && num(x[1]) !== null
            ? [[x[0].slice(0, 64), x[1] as number]]
            : [],
        )
        .slice(0, 64)
    : []
const rowsOf = <R>(raw: unknown, f: (o: Record<string, unknown>) => R | null): R[] =>
  (Array.isArray(raw) ? raw : []).slice(0, 20000).flatMap((x) => {
    const r = x && typeof x === 'object' ? f(x as Record<string, unknown>) : null
    return r ? [r] : []
  })
const ago = (now: () => number, t: number | null) => (t === null ? null : now() - t)
const short = (hex: string) => `${hex.slice(0, 12)}…`
/** Every distinct value, most common first: filters offer them all (qol item 19). */
const top = (values: string[]) => {
  const c = new Map<string, number>()
  for (const v of values) c.set(v, (c.get(v) ?? 0) + 1)
  return [...c.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k)
}
const all = (id = 'all'): FilterPreset => ({
  id,
  name: 'all',
  pinned: true,
  builtin: true,
  filter: emptyFilter(),
})
const fmtAgo = (s: number | null) =>
  s === null
    ? '—'
    : s < 3600
      ? `${Math.max(0, Math.round(s / 60))}m`
      : s < 86400
        ? `${Math.round(s / 3600)}h`
        : `${Math.round(s / 86400)}d`

export const toMonitorRows = (raw: unknown): MonitorRow[] =>
  rowsOf(raw, (o) => {
    const pubkey = hex64(o.pubkey)
    const path = sitePath(o.path, 'monitors')
    if (!pubkey || !path) return null
    return {
      pubkey,
      path,
      name: str(o.name, 120),
      nostrwatch: o.nostrwatch === true,
      frequency: num(o.frequency),
      checks: strList(o.checks),
      networks: strList(o.networks, 8),
      relaysSeen: num(o.relaysSeen) ?? 0,
      relaysReported: num(o.relaysReported),
      lastReport: num(o.lastReport),
      located: Array.isArray(o.geo) && o.geo.length === 2 && o.geo.every((x) => num(x) !== null),
    }
  })

export const toOperatorRows = (raw: unknown): OperatorRow[] =>
  rowsOf(raw, (o) => {
    const pubkey = hex64(o.pubkey)
    const path = sitePath(o.path, 'operators')
    if (!pubkey || !path) return null
    return {
      pubkey,
      path,
      name: str(o.name, 120),
      nip05: str(o.nip05, 120),
      avatar: media(o.avatar),
      relays: Array.isArray(o.relays) ? o.relays.length : 0,
      online: num(o.online) ?? 0,
      software: tallyList(o.software),
      countries: strList(o.countries, 64).map((c) => c.toLowerCase()),
      hosting: tallyList(o.hosting),
    }
  })

export const toSoftwareRows = (raw: unknown): SoftwareRow[] =>
  rowsOf(raw, (o) => {
    const family = str(o.family, 64)
    const path = sitePath(o.path, 'software')
    if (!family || !path) return null
    const v = o.versions && typeof o.versions === 'object' && !Array.isArray(o.versions) ? o.versions : {}
    return {
      family,
      path,
      url: str(o.url, 512),
      relays: num(o.relays) ?? 0,
      versions: Object.keys(v).length,
      online: num(o.online) ?? 0,
      operators: num(o.operators) ?? 0,
      top: str(o.top, 64),
      spread: (Array.isArray(o.spread) ? o.spread : [])
        .flatMap((x) => (num(x) === null ? [] : [x as number]))
        .slice(0, 6),
    }
  })

export function monitorsSpec(now: () => number = () => Math.floor(Date.now() / 1000)): TableSpec<MonitorRow> {
  const fields: Record<string, Field<MonitorRow>> = {
    monitor: { label: 'monitor', type: 'text', get: (r) => r.name ?? r.pubkey },
    official: { label: 'nostr.watch', type: 'bool', indexed: true, get: (r) => r.nostrwatch },
    frequency: { label: 'frequency s', type: 'num', get: (r) => r.frequency },
    checks: {
      label: 'checks',
      type: 'text',
      get: (r) => r.checks.join(' '),
    },
    networks: { label: 'networks', type: 'text', get: (r) => r.networks.join(' ') },
    // a monitor outside the build's set: the relays it reports (counted at build), as the table shows
    seen: { label: 'relays seen', type: 'num', get: (r) => r.relaysReported ?? r.relaysSeen },
    report: { label: 'last report', type: 'date', get: (r) => ago(now, r.lastReport) },
  }
  return {
    id: 'monitors',
    label: 'monitors',
    toRows: toMonitorRows,
    fields,
    columns: [
      { key: 'monitor', label: 'monitor', width: 240 },
      { key: 'frequency', label: 'frequency', num: true, width: 96, align: 'end' },
      { key: 'checks', label: 'checks', width: 220 },
      { key: 'networks', label: 'networks', width: 140 },
      { key: 'seen', label: 'relays seen', num: true, width: 104, align: 'end' },
      { key: 'report', label: 'last report', num: true, width: 104, align: 'end' },
    ],
    defaultCols: ['monitor', 'frequency', 'checks', 'seen', 'report'],
    text: (r) => `${r.name ?? ''} ${r.pubkey}`,
    linkCol: 'monitor',
    title: (r) => r.name ?? short(r.pubkey),
    path: (r) => r.path,
    cell: (r, k) =>
      k === 'frequency'
        ? r.frequency === null
          ? '—'
          : `${r.frequency}s`
        : k === 'checks'
          ? r.checks.join(' · ')
          : k === 'networks'
            ? r.networks.join(' · ')
            : k === 'seen'
              ? String(r.relaysSeen)
              : k === 'report'
                ? fmtAgo(ago(now, r.lastReport))
                : '',
    filters: [
      all(),
      {
        id: 'active',
        name: 'reported < 1h',
        pinned: true,
        builtin: true,
        filter: { mode: 'and', items: [{ f: 'report', op: 'within', v: '1h' }] },
      },
      {
        id: 'official',
        name: 'nostr.watch',
        pinned: true,
        builtin: true,
        filter: { mode: 'and', items: [{ f: 'official', op: 'is', v: true }] },
      },
    ],
    columnSets: [
      {
        id: 'default',
        name: 'default',
        builtin: true,
        cols: ['monitor', 'frequency', 'checks', 'seen', 'report'],
      },
      { id: 'compact', name: 'compact', builtin: true, cols: ['monitor', 'seen'] },
    ],
  }
}

export function operatorsSpec(): TableSpec<OperatorRow> {
  return {
    id: 'operators',
    label: 'operators',
    toRows: toOperatorRows,
    fields: {
      operator: { label: 'operator', type: 'text', get: (r) => (r.name ?? r.pubkey).toLowerCase() },
      named: { label: 'has name', type: 'bool', indexed: true, get: (r) => r.name !== null },
      relays: { label: 'relays', type: 'num', get: (r) => r.relays },
      online: { label: 'online', type: 'num', get: (r) => r.online },
      countries: { label: 'countries', type: 'num', get: (r) => r.countries.length },
      software: { label: 'software', type: 'text', get: (r) => r.software.map(([k]) => k).join(' ') },
      hosting: { label: 'hosting', type: 'text', get: (r) => r.hosting.map(([k]) => k).join(' ') },
      nip05: { label: 'nip-05', type: 'bool', indexed: true, get: (r) => r.nip05 !== null },
    },
    columns: [
      { key: 'operator', label: 'operator', width: 320 },
      { key: 'relays', label: 'relays', num: true, width: 88, align: 'end' },
      { key: 'online', label: 'online', num: true, width: 88, align: 'end' },
      { key: 'software', label: 'software mix', width: 240 },
      { key: 'countries', label: 'countries', width: 120 },
      { key: 'hosting', label: 'hosting', width: 200 },
      { key: 'nip05', label: 'identity', width: 100 },
    ],
    defaultCols: ['operator', 'relays', 'online', 'software', 'countries', 'hosting', 'nip05'],
    text: (r) => `${r.name ?? ''} ${r.pubkey} ${r.nip05 ?? ''}`,
    linkCol: 'operator',
    title: (r) => r.name ?? short(r.pubkey),
    path: (r) => r.path,
    cell: (r, k) =>
      k === 'relays'
        ? String(r.relays)
        : k === 'online'
          ? String(r.online)
          : k === 'countries'
            ? r.countries.join(' ')
            : k === 'software'
              ? r.software.map(([s]) => s).join(' · ')
              : k === 'hosting'
                ? r.hosting.map(([s]) => s).join(' · ')
                : k === 'nip05'
                  ? r.nip05
                    ? nip05Display(r.nip05)
                    : ''
                  : '',
    filters: [
      all(),
      {
        id: 'multi',
        name: '2+ relays',
        pinned: true,
        builtin: true,
        filter: { mode: 'and', items: [{ f: 'relays', op: 'ge', v: 2 }] },
      },
      {
        id: 'named',
        name: 'has a profile',
        pinned: true,
        builtin: true,
        filter: { mode: 'and', items: [{ f: 'named', op: 'is', v: true }] },
      },
    ],
    columnSets: [
      {
        id: 'default',
        name: 'default',
        builtin: true,
        cols: ['operator', 'relays', 'online', 'software', 'countries', 'hosting', 'nip05'],
      },
    ],
  }
}

export function softwareSpec(): TableSpec<SoftwareRow> {
  return {
    id: 'software',
    label: 'software',
    toRows: toSoftwareRows,
    fields: {
      software: {
        label: 'software',
        type: 'enum',
        indexed: true,
        get: (r) => r.family.toLowerCase(),
        options: (rows) => top(rows.map((r) => r.family.toLowerCase())),
      },
      relays: { label: 'deployed', type: 'num', get: (r) => r.relays },
      online: { label: 'online %', type: 'num', get: (r) => (r.relays ? r.online / r.relays : 0) },
      versions: { label: 'versions', type: 'num', get: (r) => r.versions },
      operators: { label: 'operators', type: 'num', get: (r) => r.operators },
    },
    columns: [
      { key: 'software', label: 'family', width: 260 },
      { key: 'relays', label: 'deployed', num: true, width: 88, align: 'end' },
      { key: 'online', label: 'online', num: true, width: 88, align: 'end' },
      { key: 'versions', label: 'versions', num: true, width: 88, align: 'end' },
      { key: 'operators', label: 'operators', num: true, width: 88, align: 'end' },
    ],
    defaultCols: ['software', 'relays', 'online', 'versions', 'operators'],
    text: (r) => r.family,
    linkCol: 'software',
    title: (r) => r.family,
    path: (r) => r.path,
    cell: (r, k) =>
      k === 'relays'
        ? String(r.relays)
        : k === 'versions'
          ? String(r.versions)
          : k === 'operators'
            ? String(r.operators)
            : k === 'online'
              ? r.relays
                ? `${Math.round((r.online / r.relays) * 100)}%`
                : '—'
              : '',
    filters: [
      all(),
      {
        id: 'popular',
        name: '10+ relays',
        pinned: true,
        builtin: true,
        filter: { mode: 'and', items: [{ f: 'relays', op: 'ge', v: 10 }] },
      },
    ],
    columnSets: [
      {
        id: 'default',
        name: 'default',
        builtin: true,
        cols: ['software', 'relays', 'online', 'versions', 'operators'],
      },
    ],
  }
}

export const SPECS = { monitors: monitorsSpec, operators: operatorsSpec, software: softwareSpec } as const
export type TableId = keyof typeof SPECS
