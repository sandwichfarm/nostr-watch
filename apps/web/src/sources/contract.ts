import type { SnapshotRelay } from '../snapshot/schema.ts'
import type { Report } from '../table/row.ts'

export type SourceId = 'snapshot' | 'nip66' | 'rest' | 'cvm'

/** What a caller can ask for. Each source declares the subset it serves (see matrix.ts). */
export type Capability = 'relays.list' | 'relay.state' | 'monitors.list' | 'relay.history'

/** A relay's history (uptime and rtt series), with where it came from: rstate aggregate events or raw 1066. */
export type RelayHistory = {
  url: string
  via: 'rstate-events' | 'nip66-1066'
  monitors: number
  uptime30d: number | null
  uptimeDays: (number | null)[] | null
  rttSeries: { monitor: string; start: number; step: number; points: (number | null)[] }[]
}

/**
 * The single domain shape every source produces for a relay. A patch over the snapshot row:
 * `url` is always present; anything a source doesn't know is left out (never guessed).
 */
export type RelayPatch = { url: string } & Partial<
  Pick<SnapshotRelay, 'network' | 'nips' | 'rtt' | 'lastSeen' | 'seenBy' | 'state' | 'requirements' | 'cc'>
> & {
    software?: { family?: string | null; version?: string | null }
    /** NIP-66: the newest report per monitor in this batch ([frequency, at, monitor8]); the merge re-judges state */
    reports?: Report[]
  }

export type MonitorInfo = {
  pubkey: string
  frequency: number | null
  lastSeen: number | null
  checks: string[]
  geo: [number, number] | null
}

export interface DataSource {
  readonly id: SourceId
  readonly capabilities: ReadonlySet<Capability>
  listRelays?(signal?: AbortSignal): Promise<RelayPatch[]>
  relayState?(url: string, signal?: AbortSignal): Promise<RelayPatch | null>
  listMonitors?(signal?: AbortSignal): Promise<MonitorInfo[]>
  relayHistory?(url: string, signal?: AbortSignal): Promise<RelayHistory | null>
}

export type FailureKind = 'payment' | 'rate-limit' | 'unavailable' | 'invalid'

/** A typed failure the router understands. 402 → `payment`, 429 → `rate-limit` (with Retry-After). */
export class SourceError extends Error {
  constructor(
    message: string,
    readonly kind: FailureKind,
    readonly retryAfterMs?: number,
    readonly status?: number,
  ) {
    super(message)
  }
}

/** Normalise any relay URL to the form used as the key everywhere (lowercase host, trailing slash). */
export function relayKey(url: string): string {
  try {
    const u = new URL(url)
    if (u.protocol !== 'ws:' && u.protocol !== 'wss:') return url
    return `${u.protocol}//${u.host.toLowerCase()}${u.pathname === '' ? '/' : u.pathname}`
  } catch {
    return url
  }
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** Shape check shared by every adapter: drops anything that isn't a well-formed patch. */
export function validPatch(p: RelayPatch): boolean {
  if (!/^wss?:\/\//.test(p.url)) return false
  if (p.rtt && ![p.rtt.open, p.rtt.read, p.rtt.write].every((v) => v === null || num(v) !== null))
    return false
  if (p.nips && !p.nips.every((n) => Number.isInteger(n) && n >= 0)) return false
  return true
}
