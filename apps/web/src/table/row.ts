// The row shape the relays table works on. A structural subset of the snapshot relay (snapshot/schema.ts),
// declared here because table/ must stay independent of snapshot/. Snapshot relays are assignable to it.
import { networkOf } from '../domain/relay-network.ts'
import { relayLiveness, verdict } from '../domain/freshness.ts'
export type RelayState = 'online' | 'stale' | 'offline'
export type Report = [frequency: number, at: number, monitor: string]
export type RelayRow = {
  url: string
  host: string
  network: string
  name: string | null
  /** NIP-11 description (cards view) */
  description?: string | null
  software: { url: string | null; family: string | null; version: string | null }
  nips: number[]
  rtt: { open: number | null; read: number | null; write: number | null }
  cc: string | null
  /** [lat, lon] from the monitors' geohash (the map view's caption counts these) */
  geo?: [number, number] | null
  requirements: { auth: boolean; payment: boolean; pow: boolean; writes: boolean }
  seenBy: number
  lastSeen: number
  state: RelayState
  /** operator display label (name, else a short npub), precomputed at build */
  operator?: string | null
  /** 30-day uptime percentage and per-day ratios, when a source provides history */
  uptime30d?: number | null
  uptimeDays?: (number | null)[] | null
  /** NIP-66 only: each monitor's newest report as [that monitor's frequency (s), report time, monitor key's first
      8 hex], so the state can be re-judged in the browser with the visitor's freshness multiplier
      (domain/freshness.ts) and live reports can replace a monitor's entry */
  reports?: Report[] | null
  /** the extra columns (table/fields.ts › groups): absent when no source has them */
  contact?: string | null
  country?: string | null
  isp?: string | null
  asn?: string | null
  rttDelta24h?: number | null
  /** how many monitors have ever reported the relay (current or not), and the newest report's monitor */
  reportsN?: number | null
  monitor?: string | null
  info?: RowInfo | null
  /** the site's copies of the relay's NIP-11 icon and banner (scripts/relay-media.ts): served paths only */
  icon?: string | null
  banner?: string | null
}

export const LIMIT_KEYS = [
  'subs',
  'filters',
  'limit',
  'subid',
  'tags',
  'content',
  'message',
  'pow',
  'lower',
  'upper',
] as const
export type LimitKey = (typeof LIMIT_KEYS)[number]
export const FEE_KEYS = ['admission', 'subscription', 'publication'] as const
/** NIP-11 details (the snapshot's relay `info`): structural copy, table/ stays independent of snapshot/ */
export type RowInfo = {
  nip11: boolean
  errors?: number
  icon?: boolean
  banner?: boolean
  retention?: boolean
  opValid?: boolean
  limits?: Partial<Record<LimitKey, number>>
  fees?: Partial<Record<(typeof FEE_KEYS)[number], string>>
  geohash?: string
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const str = (v: unknown, max = 256): string | null => (typeof v === 'string' && v ? v.slice(0, max) : null)
const geoOf = (v: unknown): [number, number] | null =>
  Array.isArray(v) && v.length === 2 && Math.abs(num(v[0]) ?? 99) <= 90 && Math.abs(num(v[1]) ?? 999) <= 180
    ? [v[0] as number, v[1] as number]
    : null
const bool = (v: unknown): boolean | undefined => (typeof v === 'boolean' ? v : undefined)
const count = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= Number.MAX_SAFE_INTEGER ? v : undefined
function infoOf(v: unknown): RowInfo | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const o = v as Record<string, unknown>
  const out: RowInfo = { nip11: o.nip11 === true }
  const errors = count(o.errors)
  if (errors !== undefined) out.errors = errors
  for (const k of ['icon', 'banner', 'retention', 'opValid'] as const) {
    const b = bool(o[k])
    if (b !== undefined) out[k] = b
  }
  const lim = o.limits && typeof o.limits === 'object' ? (o.limits as Record<string, unknown>) : null
  if (lim) {
    const limits: Partial<Record<LimitKey, number>> = {}
    for (const k of LIMIT_KEYS) {
      const n = count(lim[k])
      if (n !== undefined) limits[k] = n
    }
    out.limits = limits
  }
  const fees = o.fees && typeof o.fees === 'object' ? (o.fees as Record<string, unknown>) : null
  if (fees) {
    const f: Partial<Record<(typeof FEE_KEYS)[number], string>> = {}
    for (const k of FEE_KEYS) {
      const x = str(fees[k], 40)
      if (x) f[k] = x
    }
    out.fees = f
  }
  const gh = str(o.geohash, 12)
  if (gh && /^[0-9b-hjkmnp-z]+$/.test(gh)) out.geohash = gh
  return out
}

const STATES: RelayState[] = ['online', 'stale', 'offline']
/** a copied relay or operator image (snapshot/media.ts › MEDIA_PATH): a row can only point at the site's own copies */
const MEDIA_PATH = /^\/relay-media\/[0-9a-f]{16}-(?:icon|banner)\.webp$/
export const media = (v: unknown): string | null => (typeof v === 'string' && MEDIA_PATH.test(v) ? v : null)

/** Sanitize one untrusted row (e.g. from the page's data.json twin). Returns null when unusable. */
export function toRow(raw: unknown): RelayRow | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const url = str(o.url, 512)
  if (!url || !/^wss?:\/\//i.test(url)) return null
  let host: string
  try {
    host = new URL(url).host.toLowerCase()
  } catch {
    return null
  }
  const sw = (o.software ?? {}) as Record<string, unknown>
  const rtt = (o.rtt ?? {}) as Record<string, unknown>
  const req = (o.requirements ?? {}) as Record<string, unknown>
  const state = STATES.includes(o.state as RelayState) ? (o.state as RelayState) : 'offline'
  return {
    url,
    host: str(o.host) ?? host,
    network: str(o.network, 16) ?? networkOf(host),
    name: str(o.name, 120),
    software: { url: str(sw.url, 512), family: str(sw.family, 64), version: str(sw.version, 64) },
    nips: Array.isArray(o.nips)
      ? o.nips.filter((n) => Number.isInteger(n) && n >= 0 && n < 10000).slice(0, 200)
      : [],
    rtt: { open: num(rtt.open), read: num(rtt.read), write: num(rtt.write) },
    cc: str(o.cc, 4),
    geo: geoOf(o.geo),
    requirements: {
      auth: req.auth === true,
      payment: req.payment === true,
      pow: req.pow === true,
      writes: req.writes === true,
    },
    seenBy: num(o.seenBy) ?? 0,
    lastSeen: num(o.lastSeen) ?? 0,
    state,
    description: str(o.description, 280),
    operator: str(o.operator, 64),
    uptime30d: num(o.uptime30d),
    uptimeDays: Array.isArray(o.uptimeDays)
      ? o.uptimeDays.slice(0, 30).map((d) => (typeof d === 'number' && d >= 0 && d <= 1 ? d : null))
      : null,
    contact: str(o.contact, 120),
    country: str(o.country, 64),
    isp: str(o.isp, 120),
    asn: str(o.asn, 32),
    rttDelta24h: num(o.rttDelta24h),
    reportsN: count(o.reportsN) ?? null,
    monitor: str(o.monitor, 64),
    info: infoOf(o.info),
    icon: media(o.icon),
    banner: media(o.banner),
    reports: Array.isArray(o.reports)
      ? o.reports
          .slice(0, 64)
          .filter(
            (x): x is Report =>
              Array.isArray(x) &&
              Number.isInteger(x[0]) &&
              x[0] > 0 &&
              x[0] <= 30 * 86400 &&
              Number.isInteger(x[1]) &&
              x[1] > 0 &&
              typeof x[2] === 'string' &&
              /^[0-9a-f]{8}$/.test(x[2]),
          )
          .map((x) => [x[0], x[1], x[2]] as Report)
      : null,
  }
}

export const toRows = (raw: unknown): RelayRow[] =>
  (Array.isArray(raw) ? raw : []).slice(0, 50000).flatMap((r) => {
    const x = toRow(r)
    return x ? [x] : []
  })

/**
 * Re-judge NIP-66 rows with `multiplier` (the visitor's freshness setting, domain/freshness.ts) at `at(row)`: the
 * snapshot's time for rows only the snapshot has seen (judging them at the wall clock would age every row out as
 * the build gets older), now for rows the live layer has refreshed. `only` (monitor key prefixes) limits the
 * reports to the visitor's chosen monitors. Rows without reports (an API snapshot: freshness is applied
 * server-side) keep their state. Returns the same array when nothing changed, so callers can skip a repaint.
 */
export function rejudge(
  rows: RelayRow[],
  multiplier: number,
  at: number | ((r: RelayRow) => number),
  only?: ReadonlySet<string> | null,
): RelayRow[] {
  let changed = false
  const out = rows.map((r) => {
    if (!r.reports?.length) return r
    // a relay none of the chosen monitors reports (e.g. a tor relay when no chosen monitor checks tor) is judged on
    // all its reports: the choice has no opinion about it, and judging it on none would turn it offline
    const chosen = only?.size ? r.reports.filter((x) => only.has(x[2])) : r.reports
    const reports = chosen.length ? chosen : r.reports
    const { state, seenBy } = judgeReports(reports, multiplier, typeof at === 'number' ? at : at(r))
    if (state === r.state && seenBy === r.seenBy) return r
    changed = true
    return { ...r, state, seenBy }
  })
  return changed ? out : rows
}

/** A relay's state and the number of monitors that are current for it, from its per-monitor reports. */
export function judgeReports(
  reports: readonly Report[],
  multiplier: number,
  now: number,
): { state: RelayState; seenBy: number } {
  const xs = reports.map(([frequency, at]) => ({ frequency, at }))
  return {
    state: relayLiveness(xs, multiplier, now),
    seenBy: xs.filter((x) => verdict(x.at, x.frequency, multiplier, now) === 'current').length,
  }
}

/** Newest report per monitor: `incoming` replaces a monitor's entry only when it is newer. */
export function mergeReports(
  current: readonly Report[] | null | undefined,
  incoming: readonly Report[],
): Report[] {
  const by = new Map((current ?? []).map((r) => [r[2], r]))
  for (const r of incoming) {
    const prev = by.get(r[2])
    if (!prev || r[1] > prev[1]) by.set(r[2], r)
  }
  return [...by.values()]
}
