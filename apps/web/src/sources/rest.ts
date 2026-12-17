import {
  relayKey,
  SourceError,
  validPatch,
  type DataSource,
  type MonitorInfo,
  type RelayPatch,
} from './contract.ts'
import { CAPABILITIES } from './matrix.ts'
import { softwareFamily } from '../snapshot/aggregate.ts'

/** rstate's per-field aggregate: `{ value, support, sampleSize }`. */
type Agg<T> = { value?: T } | undefined
export type RestRelay = {
  relayUrl: string
  lastSeenAt?: number | null
  observationCount?: number
  network?: Agg<string>
  software?: { family?: Agg<string>; version?: Agg<string> }
  rtt?: { open?: Agg<number>; read?: Agg<number>; write?: Agg<number> }
  nips?: { list?: number[] }
  requirements?: { auth?: Agg<boolean>; payment?: Agg<boolean>; pow?: Agg<boolean>; writes?: Agg<boolean> }
  geo?: { country?: Agg<string> }
}
export type RestMonitor = {
  pubkey: string
  frequency?: number | null
  lastSeenAt?: number | null
  lastSeen?: number | null
  checks?: string[]
}

const v = <T>(a: Agg<T>): T | undefined => a?.value

export function patchFromRest(r: RestRelay, now: number): RelayPatch {
  const lastSeen = r.lastSeenAt ?? undefined
  const age = lastSeen === undefined ? Infinity : now - lastSeen
  const req = r.requirements
  return {
    url: relayKey(r.relayUrl),
    network: v(r.network),
    nips: r.nips?.list,
    rtt: { open: v(r.rtt?.open) ?? null, read: v(r.rtt?.read) ?? null, write: v(r.rtt?.write) ?? null },
    lastSeen,
    seenBy: r.observationCount,
    state: age <= 2 * 3600 ? 'online' : age <= 24 * 3600 ? 'stale' : 'offline',
    requirements: req
      ? { auth: !!v(req.auth), payment: !!v(req.payment), pow: !!v(req.pow), writes: v(req.writes) !== false }
      : undefined,
    cc: v(r.geo?.country) ?? undefined,
    // rstate reports the software repository URL; the family name is derived exactly as the snapshot does.
    software: r.software
      ? { family: softwareFamily(v(r.software.family)), version: v(r.software.version) ?? null }
      : undefined,
  }
}

export type RestOptions = {
  base: string
  timeoutMs: number
  /** Requests per second (client-side token bucket, matching the service's limit). */
  rps: number
  fetch?: typeof fetch
  now?: () => number
  pageSize?: number
}

/** Parse Retry-After (seconds or HTTP date) into milliseconds. */
export function retryAfterMs(h: string | null, now = Date.now()): number | undefined {
  if (!h) return undefined
  const s = Number(h)
  if (Number.isFinite(s)) return Math.max(0, s * 1000)
  const t = Date.parse(h)
  return Number.isNaN(t) ? undefined : Math.max(0, t - now)
}

export function restSource(opts: RestOptions): DataSource {
  const f = opts.fetch ?? fetch
  const base = opts.base.replace(/\/$/, '')
  const etags = new Map<string, { etag: string; body: unknown }>()
  let nextSlot = 0
  const nowSec = () => opts.now?.() ?? Math.floor(Date.now() / 1000)

  async function throttle() {
    const gap = 1000 / opts.rps
    const t = Date.now()
    const wait = Math.max(0, nextSlot - t)
    nextSlot = Math.max(t, nextSlot) + gap
    if (wait) await new Promise((r) => setTimeout(r, wait))
  }

  async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
    await throttle()
    const url = `${base}${path}`
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), opts.timeoutMs)
    signal?.addEventListener('abort', () => ctl.abort(), { once: true })
    const cached = etags.get(url)
    let res: Response
    try {
      // Fetch policy (security parity 14): no credentials, no referrer, never follow redirects.
      res = await f(url, {
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        redirect: 'error',
        signal: ctl.signal,
        headers: { accept: 'application/json', ...(cached ? { 'if-none-match': cached.etag } : {}) },
      })
    } catch (e) {
      throw new SourceError(`rest: ${(e as Error).message}`, 'unavailable')
    } finally {
      clearTimeout(timer)
    }
    if (res.status === 304 && cached) return cached.body as T
    if (res.status === 402) throw new SourceError('rest: payment required', 'payment', undefined, 402)
    if (res.status === 429)
      throw new SourceError(
        'rest: rate limited',
        'rate-limit',
        retryAfterMs(res.headers.get('retry-after')),
        429,
      )
    if (!res.ok) throw new SourceError(`rest: HTTP ${res.status}`, 'unavailable', undefined, res.status)
    let body: unknown
    try {
      body = await res.json()
    } catch {
      throw new SourceError('rest: invalid JSON', 'invalid')
    }
    const etag = res.headers.get('etag')
    if (etag) etags.set(url, { etag, body })
    return body as T
  }

  const size = opts.pageSize ?? 500
  return {
    id: 'rest',
    capabilities: new Set(CAPABILITIES.rest),
    async listRelays(signal) {
      const out: RelayPatch[] = []
      for (let offset = 0; ; offset += size) {
        const page = await get<{ relays?: RestRelay[] }>(
          `/relays/detailed?limit=${size}&offset=${offset}`,
          signal,
        )
        const rows = page.relays ?? []
        out.push(...rows.map((r) => patchFromRest(r, nowSec())).filter(validPatch))
        if (rows.length < size) break
      }
      return out
    },
    async relayState(url, signal) {
      const body = await get<{ relay?: RestRelay } & Partial<RestRelay>>(
        `/relays/state?relayUrl=${encodeURIComponent(url)}`,
        signal,
      )
      const r = body.relay ?? (body.relayUrl ? (body as RestRelay) : null)
      if (!r) return null
      const p = patchFromRest(r, nowSec())
      return validPatch(p) ? p : null
    },
    async listMonitors(signal) {
      const body = await get<{ monitors?: RestMonitor[] }>(`/monitors?limit=500`, signal)
      // Entries without a pubkey are dropped (a local rstate can return empty objects here).
      return (body.monitors ?? [])
        .filter((m) => typeof m?.pubkey === 'string' && /^[0-9a-f]{64}$/.test(m.pubkey))
        .map(
          (m): MonitorInfo => ({
            pubkey: m.pubkey,
            frequency: m.frequency ?? null,
            lastSeen: m.lastSeenAt ?? m.lastSeen ?? null,
            checks: m.checks ?? [],
            geo: null,
          }),
        )
    },
  }
}
