// API mode (findings §5.1): the nostr.watch REST API (rstate) for current relay state and monitors.
// rstate applies freshness server-side (online = lastOpenAt within its monitors' frequency), so its states are taken
// as given and never re-judged with the NIP-66 multiplier. Free endpoints only: a 402 is a fall-through, never paid.
// Every response is schema-validated; a 402, 404, timeout, empty body or schema mismatch throws an ApiError the
// build treats as "fall back to NIP-66".
import { z } from 'zod'
import { networkOf, relayUrlKey, median } from './aggregate.ts'
import { softwareFamily } from '../domain/software-view.ts'
import {
  SNAPSHOT_VERSION,
  parseSnapshot,
  type Snapshot,
  type SnapshotMonitor,
  type SnapshotRelay,
} from './schema.ts'

export type ApiFailure = 'payment' | 'not-found' | 'unavailable' | 'invalid' | 'empty'
export class ApiError extends Error {
  readonly kind: ApiFailure
  constructor(message: string, kind: ApiFailure) {
    super(message)
    this.kind = kind
  }
}

const agg = <T extends z.ZodTypeAny>(t: T) => z.object({ value: t.optional() }).passthrough().optional()
/** rstate CompactRelayState (src/types/response-formats.ts:28-62), the fields this site reads. */
export const apiRelaySchema = z
  .object({
    relayUrl: z.string().regex(/^wss?:\/\//),
    lastSeenAt: z.number().int().nullable().optional(),
    lastOpenAt: z.number().int().nullable().optional(),
    observationCount: z.number().int().nonnegative().optional(),
    network: agg(z.string()),
    software: z
      .object({ family: agg(z.string()), version: agg(z.string()) })
      .partial()
      .optional(),
    rtt: z
      .object({ open: agg(z.number()), read: agg(z.number()), write: agg(z.number()) })
      .partial()
      .optional(),
    nips: z
      .object({ list: z.array(z.number().int().nonnegative()) })
      .partial()
      .optional(),
    requirements: z.record(z.string(), agg(z.boolean())).optional(),
    country: agg(z.string()).or(z.string()).optional(),
    geo: z.object({ lat: z.number(), lon: z.number() }).partial().passthrough().optional(),
  })
  .passthrough()
export const apiRelayPageSchema = z
  .object({ relays: z.array(apiRelaySchema), total: z.number().int().nonnegative() })
  .passthrough()
export const apiUrlListSchema = z.object({ relays: z.array(z.string()) }).passthrough()
export const apiMonitorSchema = z
  .object({
    pubkey: z.string().regex(/^[0-9a-f]{64}$/),
    frequency: z.number().int().positive(),
    checks: z.array(z.string()).optional(),
    lastSeen: z.number().int().nullable().optional(),
    geo: z.object({ lat: z.number(), lon: z.number() }).partial().passthrough().nullable().optional(),
  })
  .passthrough()
export const apiMonitorsSchema = z.object({ monitors: z.array(apiMonitorSchema) }).passthrough()

export interface ApiOptions {
  base: string
  timeoutMs: number
  /** rstate caps list endpoints at 200 */
  pageSize?: number
  fetch?: typeof fetch
  now?: number
  named?: Record<string, string>
}

async function getJson<T extends z.ZodTypeAny>(
  o: ApiOptions,
  path: string,
  schema: T,
  init?: { method: 'POST'; body: unknown },
): Promise<z.infer<T>> {
  const f = o.fetch ?? fetch
  const url = `${o.base.replace(/\/$/, '')}${path}`
  let res: Response
  try {
    res = await f(url, {
      method: init?.method ?? 'GET',
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(o.timeoutMs),
      headers: { accept: 'application/json', ...(init ? { 'content-type': 'application/json' } : {}) },
      ...(init ? { body: JSON.stringify(init.body) } : {}),
    })
  } catch (e) {
    throw new ApiError(`api ${path}: ${(e as Error).message}`, 'unavailable')
  }
  if (res.status === 402)
    throw new ApiError(`api ${path}: 402 payment required (builds never pay)`, 'payment')
  if (res.status === 404) throw new ApiError(`api ${path}: 404 not offered`, 'not-found')
  if (!res.ok) throw new ApiError(`api ${path}: HTTP ${res.status}`, 'unavailable')
  let body: unknown
  try {
    body = await res.json()
  } catch {
    throw new ApiError(`api ${path}: not JSON`, 'invalid')
  }
  const r = schema.safeParse(body)
  if (!r.success)
    throw new ApiError(
      `api ${path}: schema mismatch at ${r.error.issues[0]?.path.join('.') || '(root)'}`,
      'invalid',
    )
  return r.data
}

/** Current relay state from the API (paged /relays/detailed, states from /relays/online|offline). */
export async function fetchApiRelays(o: ApiOptions) {
  const size = o.pageSize ?? 200
  const relays: z.infer<typeof apiRelaySchema>[] = []
  for (let offset = 0; ; offset += size) {
    const page = await getJson(o, `/relays/detailed?limit=${size}&offset=${offset}`, apiRelayPageSchema)
    relays.push(...page.relays)
    if (page.relays.length < size || relays.length >= page.total) {
      if (relays.length < page.total)
        throw new ApiError(`api: partial relay list (${relays.length} of ${page.total})`, 'empty')
      break
    }
  }
  if (!relays.length) throw new ApiError('api: no relays', 'empty')
  const online = new Set(
    (await getJson(o, '/relays/online', apiUrlListSchema, { method: 'POST', body: {} })).relays,
  )
  const offline = new Set(
    (await getJson(o, '/relays/offline', apiUrlListSchema, { method: 'POST', body: {} })).relays,
  )
  return { relays, online, offline }
}

export async function fetchApiMonitors(o: ApiOptions) {
  const out: z.infer<typeof apiMonitorSchema>[] = []
  const size = o.pageSize ?? 200
  for (let offset = 0; ; offset += size) {
    const page = await getJson(o, `/monitors?limit=${size}&offset=${offset}`, apiMonitorsSchema)
    out.push(...page.monitors)
    if (page.monitors.length < size) break
  }
  if (!out.length) throw new ApiError('api: no monitors', 'empty')
  return out
}

/** The API's answers as a Snapshot. Fields the API doesn't carry are null; states are the API's own. */
export function apiSnapshot(
  data: Awaited<ReturnType<typeof fetchApiRelays>>,
  monitors: Awaited<ReturnType<typeof fetchApiMonitors>>,
  o: ApiOptions & { fetchedAt: string; elapsedMs?: number },
): Snapshot {
  const now = o.now ?? Math.floor(Date.now() / 1000)
  const named = o.named ?? {}
  const v = <T>(a: { value?: T } | undefined) => a?.value
  const relays: SnapshotRelay[] = []
  const seen = new Set<string>()
  for (const r of data.relays) {
    const key = relayUrlKey(r.relayUrl)
    if (!key || seen.has(key)) continue
    seen.add(key)
    const url = /^wss?:\/\/[^/?]+$/.test(key) ? `${key}/` : key
    const state: SnapshotRelay['state'] =
      data.online.has(r.relayUrl) || data.online.has(url) || data.online.has(key)
        ? 'online'
        : data.offline.has(r.relayUrl) || data.offline.has(url) || data.offline.has(key)
          ? 'stale'
          : 'offline'
    const sw = v(r.software?.family) ?? null
    const req = r.requirements ?? {}
    const country = typeof r.country === 'string' ? r.country : v(r.country)
    const num = (x: number | undefined) => (typeof x === 'number' ? Math.round(x) : null)
    relays.push({
      url,
      host: url.replace(/^wss?:\/\//, '').replace(/\/+$/, ''),
      proto: url.startsWith('wss://') ? 'wss' : 'ws',
      network: v(r.network) ?? networkOf(url),
      name: null,
      description: null,
      contact: null,
      software: { url: sw, family: softwareFamily(sw), version: v(r.software?.version) ?? null },
      nips: [...new Set(r.nips?.list ?? [])].sort((a, b) => a - b),
      rtt: { open: num(v(r.rtt?.open)), read: num(v(r.rtt?.read)), write: num(v(r.rtt?.write)) },
      observations: [],
      cc: country && /^[A-Za-z]{2}$/.test(country) ? country.toUpperCase() : null,
      country: null,
      geo: typeof r.geo?.lat === 'number' && typeof r.geo?.lon === 'number' ? [r.geo.lat, r.geo.lon] : null,
      isp: null,
      asn: null,
      operator: null,
      requirements: {
        auth: Boolean(v(req.auth)),
        payment: Boolean(v(req.payment)),
        pow: Boolean(v(req.pow)),
        writes: Boolean(v(req.writes)),
      },
      seenBy: 0,
      lastSeen: r.lastSeenAt ?? r.lastOpenAt ?? 0,
      state,
    })
  }
  const mons: SnapshotMonitor[] = monitors
    .map((m) => ({
      pubkey: m.pubkey,
      name: named[m.pubkey] ?? null,
      nostrwatch: m.pubkey in named,
      frequency: m.frequency,
      checks: [...new Set(m.checks ?? [])].sort(),
      networks: ['clearnet'],
      geo:
        typeof m.geo?.lat === 'number' && typeof m.geo?.lon === 'number'
          ? ([m.geo.lat, m.geo.lon] as [number, number])
          : null,
      announced: m.lastSeen ?? 0,
      relaysSeen: 0,
      lastReport: m.lastSeen ?? null,
    }))
    .sort((a, b) => Number(b.nostrwatch) - Number(a.nostrwatch) || (a.pubkey < b.pubkey ? -1 : 1))
  const count = (s: SnapshotRelay['state']) => relays.filter((r) => r.state === s).length
  const byNetwork: Record<string, { relays: number; online: number }> = {}
  for (const r of relays) {
    const n = (byNetwork[r.network] ??= { relays: 0, online: 0 })
    n.relays++
    if (r.state === 'online') n.online++
  }
  const swMap = new Map<
    string,
    { family: string; url: string | null; relays: number; versions: Record<string, number> }
  >()
  for (const r of relays) {
    if (!r.software.family) continue
    const s = swMap.get(r.software.family) ?? {
      family: r.software.family,
      url: r.software.url,
      relays: 0,
      versions: {},
    }
    s.relays++
    const ver = r.software.version ?? 'unknown'
    s.versions[ver] = (s.versions[ver] ?? 0) + 1
    swMap.set(r.software.family, s)
  }
  const software = [...swMap.values()].sort((a, b) => b.relays - a.relays || (a.family < b.family ? -1 : 1))
  const STATE_RANK = { online: 0, stale: 1, offline: 2 } as const
  relays.sort((a, b) => STATE_RANK[a.state] - STATE_RANK[b.state] || (a.url < b.url ? -1 : 1))
  return parseSnapshot({
    snapshotVersion: SNAPSHOT_VERSION,
    meta: {
      snapshotAt: now,
      fetchedAt: o.fetchedAt,
      source: 'rest',
      mode: 'api',
      provenance: {
        state: { source: 'rest', note: null, monitors: mons.length },
        monitors: { source: 'rest', note: null, monitors: mons.length },
      },
      ...(o.elapsedMs !== undefined ? { elapsedMs: o.elapsedMs } : {}),
      sources: { relays: [o.base], indexers: [] },
      counts: { relaysObserved: relays.length, relaysInSnapshot: relays.length },
      degraded: [],
      synthesized: [],
    },
    network: {
      relays: relays.length,
      online: count('online'),
      stale: count('stale'),
      offline: count('offline'),
      monitors: mons.length,
      operators: 0,
      software: software.length,
      medianOpen: median(
        relays.filter((r) => r.state === 'online').flatMap((r) => (r.rtt.open === null ? [] : [r.rtt.open])),
      ),
      byNetwork,
      trends: null,
    },
    relays,
    monitors: mons,
    operators: [],
    software,
  })
}
