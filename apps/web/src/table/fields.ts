// Relay fields and columns (tables.md). One definition per key drives filtering, sorting, the column picker
// (grouped), the table cell and the cards' field list. The set covers the old GUI's columns (apps/gui
// config/dataTable/relays.ts; comparison in the qol notes, columns.md) wherever NIP-66 data carries them.
import type { RelayRow as SnapshotRelay, LimitKey } from './row.ts'
import type { FieldType } from './query.ts'

export type Field<R> = {
  label: string
  type: FieldType
  get: (r: R) => unknown
  /** what the column sorts by, when it differs from the value filters compare (a date filters by its age) */
  sort?: (r: R) => unknown
  /** enum options (or a function of the rows) */
  options?: (rows: R[]) => string[]
  /** inverted-index key for enum/bool fields */
  indexed?: boolean
}

export const access = (r: SnapshotRelay) =>
  r.requirements.payment ? 'paid' : r.requirements.auth || r.nips.includes(42) ? 'auth' : 'open'

/** Every distinct value, most common first (no cutoff: a filter must offer every value in the data, qol item 19). */
const top = (values: string[]) => {
  const c = new Map<string, number>()
  for (const v of values) c.set(v, (c.get(v) ?? 0) + 1)
  return [...c.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k)
}
const topOf = (get: (r: SnapshotRelay) => string) => (rows: SnapshotRelay[]) => top(rows.map(get))

/** The picker's groups, in order. */
export const GROUPS = [
  { key: 'relay', label: 'relay' },
  { key: 'status', label: 'status' },
  { key: 'performance', label: 'performance' },
  { key: 'software', label: 'software & nips' },
  { key: 'access', label: 'access & policy' },
  { key: 'limits', label: 'limits (nip-11)' },
  { key: 'fees', label: 'fees (nip-11)' },
  { key: 'location', label: 'location & network' },
  { key: 'operator', label: 'operator' },
  { key: 'document', label: 'nip-11 document' },
] as const
export type GroupKey = (typeof GROUPS)[number]['key']

/** Yes/no for a value only some sources carry: '—' (unknown) when it is absent. */
const yn = (v: boolean | null | undefined) => (v == null ? '—' : v ? 'yes' : 'no')
const YN = () => ['yes', 'no', '—']
const n0 = (v: number | null | undefined) => (v == null ? null : v)
const limit = (k: LimitKey) => (r: SnapshotRelay) => n0(r.info?.limits?.[k])
const utc = (s: number) => new Date(s * 1000).toISOString().slice(0, 10)

/**
 * A table column. `fmt` renders the cell as plain text; null renders the honest empty state ("—", titled
 * `empty`). Keys with a rich cell in the table (host, state, software, operator, access, uptime, seen, last)
 * render there and use `fmt` in the cards.
 */
export type Column = {
  key: string
  label: string
  /** the relays picker's section (the other tables have none) */
  group?: GroupKey
  unit?: string
  num?: boolean
  /** fixed pixel width (the div-grid tables in islands/tables); the relays table is a real table with auto layout */
  width?: number
  align?: 'start' | 'end'
  /** picker hint: what the column shows */
  title?: string
  fmt?: (r: SnapshotRelay) => string | null
  /** why a cell may be empty */
  empty?: string
}

type Def = Column & { field: Field<SnapshotRelay> }
const NO_NIP11 = 'the relay publishes no nip-11 value for this'
const NO_SOURCE = 'no monitor reports this for the relay'

function defs(now: () => number): Def[] {
  const num = (
    key: string,
    label: string,
    group: GroupKey,
    get: (r: SnapshotRelay) => number | null | undefined,
    extra: Partial<Column> = {},
  ): Def => ({
    key,
    label,
    group,
    num: true,
    fmt: (r) => {
      const v = get(r)
      return v == null ? null : String(v)
    },
    empty: NO_NIP11,
    ...extra,
    field: { label: extra.title ?? label, type: 'num', get: (r) => get(r) ?? null },
  })
  const yesno = (
    key: string,
    label: string,
    group: GroupKey,
    get: (r: SnapshotRelay) => boolean | null | undefined,
    extra: Partial<Column> = {},
  ): Def => ({
    key,
    label,
    group,
    fmt: (r) => {
      const v = get(r)
      return v == null ? null : v ? 'yes' : 'no'
    },
    empty: NO_NIP11,
    ...extra,
    field: { label: extra.title ?? label, type: 'enum', indexed: true, get: (r) => yn(get(r)), options: YN },
  })
  /** a requirement every row carries (never unknown): a bool field, as presets and URLs already use it */
  const flag = (key: string, label: string, title: string, get: (r: SnapshotRelay) => boolean): Def => ({
    key,
    label,
    group: 'access',
    title,
    fmt: (r) => (get(r) ? 'yes' : 'no'),
    field: { label: title, type: 'bool', indexed: true, get },
  })
  const text = (
    key: string,
    label: string,
    group: GroupKey,
    get: (r: SnapshotRelay) => string | null | undefined,
    extra: Partial<Column> = {},
  ): Def => ({
    key,
    label,
    group,
    fmt: (r) => get(r) || null,
    empty: NO_SOURCE,
    ...extra,
    field: { label: extra.title ?? label, type: 'text', get: (r) => get(r) ?? '' },
  })
  const ms = (k: 'open' | 'read' | 'write') =>
    num(k, k, 'performance', (r) => r.rtt[k], { unit: 'ms', title: `${k} ms`, empty: NO_SOURCE })
  return [
    // relay
    {
      key: 'host',
      label: 'relay',
      group: 'relay',
      fmt: (r) => r.host,
      field: { label: 'relay host', type: 'text', get: (r) => r.host },
    },
    text('name', 'name', 'relay', (r) => r.name, { title: 'nip-11 name', empty: NO_NIP11 }),
    text('description', 'description', 'relay', (r) => r.description, {
      title: 'nip-11 description',
      empty: NO_NIP11,
    }),
    {
      key: 'network',
      label: 'network',
      group: 'relay',
      fmt: (r) => r.network,
      field: {
        label: 'network',
        type: 'enum',
        indexed: true,
        get: (r) => r.network,
        options: topOf((r) => r.network),
      },
    },
    // status
    {
      key: 'state',
      label: 'state',
      group: 'status',
      title: 'liveness',
      fmt: (r) => r.state,
      field: {
        label: 'state',
        type: 'enum',
        indexed: true,
        get: (r) => r.state,
        options: () => ['online', 'stale', 'offline'],
      },
    },
    {
      key: 'uptime',
      label: 'uptime 30d',
      group: 'status',
      num: true,
      fmt: (r) => (r.uptime30d == null ? null : `${r.uptime30d.toFixed(1)}%`),
      empty: 'no monitor publishes history (nip-66 kind 1066) for this relay',
      field: { label: 'uptime 30d %', type: 'num', get: (r) => r.uptime30d ?? null },
    },
    {
      key: 'seen',
      label: 'seen',
      group: 'status',
      num: true,
      title: 'seen by (monitors with a current report)',
      fmt: (r) => String(r.seenBy),
      field: { label: 'seen by (monitors)', type: 'num', get: (r) => r.seenBy },
    },
    num('reports', 'reports', 'status', (r) => r.reportsN, {
      title: 'monitors that have reported it (seen times)',
      empty: NO_SOURCE,
    }),
    {
      key: 'last',
      label: 'last seen',
      group: 'status',
      num: true,
      fmt: (r) => utc(r.lastSeen),
      field: { label: 'last seen', type: 'date', get: (r) => now() - r.lastSeen, sort: (r) => r.lastSeen },
    },
    text('monitor', 'monitor', 'status', (r) => r.monitor, { title: 'monitor of the newest report' }),
    // performance
    ms('open'),
    ms('read'),
    ms('write'),
    num('rtt', 'avg rtt', 'performance', (r) => avgRtt(r), {
      unit: 'ms',
      title: 'average of open, read and write',
      empty: NO_SOURCE,
    }),
    num(
      'delta',
      'Δ 24h',
      'performance',
      (r) => (r.rttDelta24h == null ? null : Math.round(r.rttDelta24h * 100)),
      {
        unit: '%',
        title: 'open rtt change over 24 h',
        empty: 'no rtt history for this relay',
      },
    ),
    // software & nips
    {
      key: 'software',
      label: 'software',
      group: 'software',
      fmt: (r) => r.software.family,
      empty: 'unknown software',
      field: {
        label: 'software',
        type: 'enum',
        indexed: true,
        get: (r) => r.software.family ?? 'unknown',
        options: topOf((r) => r.software.family ?? 'unknown'),
      },
    },
    text('version', 'version', 'software', (r) => r.software.version, { empty: NO_NIP11 }),
    {
      key: 'nips',
      label: 'nips',
      group: 'software',
      num: true,
      title: 'supported nips (count; filter by number)',
      fmt: (r) => String(r.nips.length),
      field: { label: 'nips', type: 'nips', get: (r) => r.nips },
    },
    // access & policy
    {
      key: 'access',
      label: 'access',
      group: 'access',
      fmt: access,
      field: {
        label: 'access',
        type: 'enum',
        indexed: true,
        get: access,
        options: () => ['open', 'auth', 'paid'],
      },
    },
    flag('paid', 'payment', 'payment required', (r) => r.requirements.payment),
    flag('auth', 'auth', 'auth required', (r) => access(r) === 'auth'),
    flag('pow', 'pow', 'proof of work required', (r) => r.requirements.pow),
    flag('writes', 'restricted writes', 'restricted writes', (r) => r.requirements.writes),
    yesno('retention', 'retention', 'access', (r) => (r.info?.nip11 ? (r.info.retention ?? false) : null), {
      title: 'publishes a retention policy',
    }),
    // limits (nip-11 limitation)
    num('maxSubs', 'max subs', 'limits', limit('subs'), { title: 'max subscriptions' }),
    num('maxFilters', 'max filters', 'limits', limit('filters')),
    num('maxLimit', 'max limit', 'limits', limit('limit')),
    num('maxSubid', 'max sub id', 'limits', limit('subid'), { title: 'max subscription id length' }),
    num('maxTags', 'max tags', 'limits', limit('tags'), { title: 'max event tags' }),
    num('maxContent', 'max content', 'limits', limit('content'), { title: 'max content length' }),
    num('maxMessage', 'max message', 'limits', limit('message'), { title: 'max message length' }),
    num('minPow', 'min pow', 'limits', limit('pow'), { title: 'min pow difficulty' }),
    num('createdLower', 'created ≥', 'limits', limit('lower'), {
      unit: 's',
      title: 'created_at lower limit (s in the past)',
    }),
    num('createdUpper', 'created ≤', 'limits', limit('upper'), {
      unit: 's',
      title: 'created_at upper limit (s in the future)',
    }),
    // fees
    text('feeAdmission', 'admission fee', 'fees', (r) => r.info?.fees?.admission, { empty: NO_NIP11 }),
    text('feeSubscription', 'subscription fee', 'fees', (r) => r.info?.fees?.subscription, {
      empty: NO_NIP11,
    }),
    text('feePublication', 'publication fee', 'fees', (r) => r.info?.fees?.publication, { empty: NO_NIP11 }),
    // location & network
    {
      key: 'cc',
      label: 'cc',
      group: 'location',
      title: 'country code',
      fmt: (r) => (r.cc ? r.cc.toLowerCase() : null),
      empty: NO_SOURCE,
      field: {
        label: 'country',
        type: 'enum',
        indexed: true,
        get: (r) => (r.cc ?? '—').toLowerCase(),
        options: topOf((r) => (r.cc ?? '—').toLowerCase()),
      },
    },
    text('country', 'country', 'location', (r) => r.country, { title: 'country name' }),
    text('isp', 'isp', 'location', (r) => r.isp),
    text('asn', 'as', 'location', (r) => r.asn, { title: 'autonomous system' }),
    text('geohash', 'geohash', 'location', (r) => r.info?.geohash),
    text(
      'coords',
      'coordinates',
      'location',
      (r) => (r.geo ? `${r.geo[0].toFixed(2)}, ${r.geo[1].toFixed(2)}` : null),
      {
        title: 'decimal degrees',
      },
    ),
    // operator
    {
      key: 'operator',
      label: 'operator',
      group: 'operator',
      fmt: (r) => r.operator ?? null,
      empty: 'no operator key in nip-11 or the reports',
      field: { label: 'operator', type: 'text', get: (r) => r.operator ?? '' },
    },
    yesno('opValid', 'operator key valid', 'operator', (r) => r.info?.opValid),
    text('contact', 'contact', 'operator', (r) => r.contact, { empty: NO_NIP11 }),
    // nip-11 document
    yesno('nip11', 'nip-11', 'document', (r) => r.info?.nip11, {
      title: 'has a nip-11 document',
      empty: NO_SOURCE,
    }),
    yesno('nip11Valid', 'nip-11 valid', 'document', (r) =>
      r.info?.nip11 ? (r.info.errors ?? 0) === 0 : null,
    ),
    num('nip11Errors', 'nip-11 issues', 'document', (r) => (r.info?.nip11 ? (r.info.errors ?? 0) : null), {
      title: 'nip-11 fields with the wrong type',
    }),
    yesno('limitations', 'limitations', 'document', (r) =>
      r.info?.nip11 ? Object.keys(r.info.limits ?? {}).length > 0 : null,
    ),
    yesno('icon', 'icon', 'document', (r) => (r.info?.nip11 ? (r.info.icon ?? false) : null)),
    yesno('banner', 'banner', 'document', (r) => (r.info?.nip11 ? (r.info.banner ?? false) : null)),
  ]
}

function avgRtt(r: SnapshotRelay): number | null {
  const xs = [r.rtt.open, r.rtt.read, r.rtt.write].filter((v): v is number => v != null)
  return xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null
}

export function relayFields(now: () => number = () => Math.floor(Date.now() / 1000)) {
  return Object.fromEntries(defs(now).map((d) => [d.key, d.field])) as Record<string, Field<SnapshotRelay>>
}

const strip = ({ field: _f, ...c }: Def): Column => c
/** Every relay column, grouped (GROUPS order) and in the mockup's order within its group. */
export const COLUMNS: Column[] = defs(() => 0).map(strip)
export const DEFAULT_COLUMNS = [
  'host',
  'state',
  'last',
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
/** Newest report first: the relays table and cards, on the static page and in the island. Never written to the URL. */
export const DEFAULT_SORT = { key: 'last', dir: 'desc' } as const
/** The relays the page opens with (the `online` preset in the default sort; ties keep the data's order). */
export const defaultRows = <R extends Pick<SnapshotRelay, 'state' | 'lastSeen'>>(relays: readonly R[]): R[] =>
  relays.filter((r) => r.state === 'online').sort((a, b) => b.lastSeen - a.lastSeen)
/** Below 840 px the mockup shows four columns (js/table.js › MOBILE_COLS). */
export const MOBILE_COLUMNS = ['host', 'state', 'open', 'software']
const BY_KEY = new Map(COLUMNS.map((c) => [c.key, c]))
export const columnByKey = (k: string) => BY_KEY.get(k)
/** The picker's sections: each group with its columns. */
export const COLUMN_GROUPS = GROUPS.map((g) => ({ ...g, columns: COLUMNS.filter((c) => c.group === g.key) }))
