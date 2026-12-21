import {
  relayKey,
  SourceError,
  validPatch,
  type DataSource,
  type MonitorInfo,
  type RelayPatch,
} from './contract.ts'
import { CAPABILITIES } from './matrix.ts'
import { softwareFamily } from '../domain/software-view.ts'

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
  labels?: Record<string, string[]>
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
  const family = softwareFamily(v(r.software?.family))
  const version = v(r.software?.version) ?? r.labels?.['nip11.version']?.[0]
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
    // Only what the server knows: a missing family or version never blanks the one the page already has.
    software:
      family || version ? { ...(family ? { family } : {}), ...(version ? { version } : {}) } : undefined,
  }
}

/** rstate rejects a larger `limit` on its list routes with a 400 (apps/rstate/src/rest/routes: `maximum: 200`). */
export const MAX_PAGE = 200

/**
 * Relay state as the server judges it (each monitor's own frequency), from its online and offline lists; a relay in
 * neither is offline. Never re-derived from `lastSeenAt`: a fixed window calls relays of slower monitors stale.
 */
export function serverState(online: readonly string[], offline: readonly string[]) {
  const on = new Set(online.map(relayKey))
  const off = new Set(offline.map(relayKey))
  return (url: string): 'online' | 'stale' | 'offline' =>
    on.has(relayKey(url)) ? 'online' : off.has(relayKey(url)) ? 'stale' : 'offline'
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

  async function throttle(signal?: AbortSignal) {
    signal?.throwIfAborted()
    const gap = 1000 / opts.rps
    const t = Date.now()
    const wait = Math.max(0, nextSlot - t)
    nextSlot = Math.max(t, nextSlot) + gap
    if (wait)
      await new Promise<void>((resolve, reject) => {
        const abort = () => {
          clearTimeout(timer)
          reject(signal?.reason)
        }
        const timer = setTimeout(() => {
          signal?.removeEventListener('abort', abort)
          resolve()
        }, wait)
        signal?.addEventListener('abort', abort, { once: true })
      })
  }

  async function get<T>(path: string, signal?: AbortSignal, post?: unknown): Promise<T> {
    await throttle(signal)
    signal?.throwIfAborted()
    const ctl = new AbortController()
    const abort = () => ctl.abort()
    const timer = setTimeout(abort, opts.timeoutMs)
    signal?.addEventListener('abort', abort, { once: true })
    try {
      return await read<T>(`${base}${path}`, ctl.signal, post)
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
    }
  }

  async function read<T>(url: string, signal: AbortSignal, post?: unknown): Promise<T> {
    const cached = post === undefined ? etags.get(url) : undefined
    let res: Response
    try {
      // Fetch policy (security parity 14): no credentials, no referrer, never follow redirects.
      res = await f(url, {
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        redirect: 'error',
        signal,
        headers: {
          accept: 'application/json',
          ...(cached ? { 'if-none-match': cached.etag } : {}),
          ...(post !== undefined ? { 'content-type': 'application/json' } : {}),
        },
        ...(post !== undefined ? { method: 'POST', body: JSON.stringify(post) } : {}),
      })
    } catch (e) {
      throw new SourceError(`rest: ${(e as Error).message}`, 'unavailable')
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
    if (etag && post === undefined) etags.set(url, { etag, body })
    return body as T
  }

  const size = Math.min(opts.pageSize ?? MAX_PAGE, MAX_PAGE)
  type Page = { relays?: RestRelay[]; total?: number }
  const relayPage = (offset: number, signal?: AbortSignal) =>
    get<Page>(`/relays/detailed?limit=${size}&offset=${offset}`, signal)
  async function urlList(path: string, signal?: AbortSignal): Promise<string[]> {
    const body = await get<{ relays?: unknown }>(path, signal, {})
    if (!Array.isArray(body.relays)) throw new SourceError(`rest: ${path}: not a list`, 'invalid')
    return body.relays.filter((u): u is string => typeof u === 'string')
  }
  return {
    id: 'rest',
    capabilities: new Set(CAPABILITIES.rest),
    async listRelays(signal) {
      // the first page alone: a 402, 429 or outage costs one request, and it says how many pages there are
      const first = await relayPage(0, signal)
      const rows = first.relays ?? []
      if (!rows.length) return []
      const total = first.total ?? rows.length
      const offsets: number[] = []
      for (let o = size; o < total; o += size) offsets.push(o)
      const [online, offline, ...rest] = await Promise.all([
        urlList('/relays/online', signal),
        urlList('/relays/offline', signal),
        ...offsets.map(async (o) => {
          const got = (await relayPage(o, signal)).relays ?? []
          // the list may shrink by a few rows while it is read; an empty page inside it is a partial answer
          if (!got.length) throw new SourceError('rest: partial relay list', 'invalid')
          return got
        }),
      ])
      const state = serverState(online, offline)
      const out = new Map<string, RelayPatch>() // by key: a list that grows between pages repeats rows
      for (const r of [...rows, ...rest.flat()]) {
        const p = { ...patchFromRest(r, nowSec()), state: state(r.relayUrl) }
        if (validPatch(p)) out.set(p.url, p)
      }
      return [...out.values()]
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
      const body = await get<{ monitors?: RestMonitor[] }>(`/monitors?limit=${MAX_PAGE}`, signal)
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
