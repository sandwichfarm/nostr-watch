// The row shape the relays table works on. A structural subset of the snapshot relay (snapshot/schema.ts),
// declared here because table/ must stay independent of snapshot/. Snapshot relays are assignable to it.
export type RelayState = 'online' | 'stale' | 'offline'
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
  /** 30-day uptime percentage and per-day ratios, when a source provides history (the snapshot has none) */
  uptime30d?: number | null
  uptimeDays?: (number | null)[] | null
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const str = (v: unknown, max = 256): string | null => (typeof v === 'string' && v ? v.slice(0, max) : null)
const geoOf = (v: unknown): [number, number] | null =>
  Array.isArray(v) && v.length === 2 && Math.abs(num(v[0]) ?? 99) <= 90 && Math.abs(num(v[1]) ?? 999) <= 180
    ? [v[0] as number, v[1] as number]
    : null
const STATES: RelayState[] = ['online', 'stale', 'offline']

const networkOf = (host: string) =>
  host.endsWith('.onion')
    ? 'tor'
    : host.endsWith('.i2p')
      ? 'i2p'
      : host.endsWith('.loki')
        ? 'loki'
        : 'clearnet'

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
  }
}

export const toRows = (raw: unknown): RelayRow[] =>
  (Array.isArray(raw) ? raw : []).slice(0, 50000).flatMap((r) => {
    const x = toRow(r)
    return x ? [x] : []
  })
