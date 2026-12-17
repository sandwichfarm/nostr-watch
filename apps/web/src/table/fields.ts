// Relay fields and columns (tables.md). One definition drives filtering, sorting and rendering.
import type { RelayRow as SnapshotRelay } from './row.ts'
import type { FieldType } from './query.ts'

export type Field<R> = {
  label: string
  type: FieldType
  get: (r: R) => unknown
  /** enum options (or a function of the rows) */
  options?: (rows: R[]) => string[]
  /** inverted-index key for enum/bool fields */
  indexed?: boolean
}

export const access = (r: SnapshotRelay) =>
  r.requirements.payment ? 'paid' : r.requirements.auth || r.nips.includes(42) ? 'auth' : 'open'

const top = (values: string[], n: number) => {
  const c = new Map<string, number>()
  for (const v of values) c.set(v, (c.get(v) ?? 0) + 1)
  return [...c.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, n)
    .map(([k]) => k)
}

export function relayFields(now: () => number = () => Math.floor(Date.now() / 1000)) {
  const f: Record<string, Field<SnapshotRelay>> = {
    host: { label: 'relay host', type: 'text', get: (r) => r.host },
    name: { label: 'nip-11 name', type: 'text', get: (r) => r.name ?? '' },
    state: {
      label: 'state',
      type: 'enum',
      indexed: true,
      get: (r) => r.state,
      options: () => ['online', 'stale', 'offline'],
    },
    network: {
      label: 'network',
      type: 'enum',
      indexed: true,
      get: (r) => r.network,
      options: (rows) =>
        top(
          rows.map((r) => r.network),
          8,
        ),
    },
    open: { label: 'open ms', type: 'num', get: (r) => r.rtt.open },
    read: { label: 'read ms', type: 'num', get: (r) => r.rtt.read },
    write: { label: 'write ms', type: 'num', get: (r) => r.rtt.write },
    software: {
      label: 'software',
      type: 'enum',
      indexed: true,
      get: (r) => r.software.family ?? 'unknown',
      options: (rows) =>
        top(
          rows.map((r) => r.software.family ?? 'unknown'),
          24,
        ),
    },
    version: { label: 'version', type: 'text', get: (r) => r.software.version ?? '' },
    nips: { label: 'nips', type: 'nips', get: (r) => r.nips },
    cc: {
      label: 'country',
      type: 'enum',
      indexed: true,
      get: (r) => (r.cc ?? '—').toLowerCase(),
      options: (rows) =>
        top(
          rows.map((r) => (r.cc ?? '—').toLowerCase()),
          24,
        ),
    },
    access: {
      label: 'access',
      type: 'enum',
      indexed: true,
      get: access,
      options: () => ['open', 'auth', 'paid'],
    },
    paid: { label: 'payment required', type: 'bool', indexed: true, get: (r) => r.requirements.payment },
    auth: { label: 'auth required', type: 'bool', indexed: true, get: (r) => access(r) === 'auth' },
    operator: { label: 'operator', type: 'text', get: (r) => r.operator ?? '' },
    uptime: { label: 'uptime 30d %', type: 'num', get: (r) => r.uptime30d ?? null },
    seen: { label: 'seen by (monitors)', type: 'num', get: (r) => r.seenBy },
    last: { label: 'last seen', type: 'date', get: (r) => now() - r.lastSeen },
  }
  return f
}

export type Column = {
  key: string
  label: string
  unit?: string
  num?: boolean
  /** fixed pixel width (the div-grid tables in islands/tables); the relays table is a real table with auto layout */
  width?: number
  align?: 'start' | 'end'
}

// The mockup's relay columns, in its order (mockups js/table.js › COLUMNS), plus write ms (an app extra, off by default).
export const COLUMNS: Column[] = [
  { key: 'host', label: 'relay' },
  { key: 'state', label: 'state' },
  { key: 'open', label: 'open', unit: 'ms', num: true },
  { key: 'read', label: 'read', unit: 'ms', num: true },
  { key: 'write', label: 'write', unit: 'ms', num: true },
  { key: 'software', label: 'software' },
  { key: 'nips', label: 'nips', num: true },
  { key: 'cc', label: 'cc' },
  { key: 'operator', label: 'operator' },
  { key: 'access', label: 'access' },
  { key: 'uptime', label: 'uptime 30d', num: true },
  { key: 'seen', label: 'seen', num: true },
  { key: 'last', label: 'last seen', num: true },
]
export const DEFAULT_COLUMNS = [
  'host',
  'state',
  'open',
  'read',
  'software',
  'nips',
  'cc',
  'operator',
  'access',
  'uptime',
  'seen',
]
/** Below 840 px the mockup shows four columns (js/table.js › MOBILE_COLS). */
export const MOBILE_COLUMNS = ['host', 'state', 'open', 'software']
export const columnByKey = (k: string) => COLUMNS.find((c) => c.key === k)
