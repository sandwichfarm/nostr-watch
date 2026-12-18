// Runtime source health (mockups sources.html: each card's "last ok" and "p50", its state, and "events · last
// 10 minutes"). One recorder per document, fed wherever the app really talks to a source: today that is the
// NIP-66 subscriptions over websockets (home live strip, /relays/, the /sources/ probe); the REST and CVM
// adapters have no runtime caller yet, so their rows stay empty until one exists. Kept in memory (soft
// navigations keep module state) and in sessionStorage, so a hard load within the visit still shows it.
export type HealthSource = 'rest' | 'cvm' | 'nip66' | 'local' | 'router'
export type HealthKind = 'ok' | 'warn' | 'bad'
export type HealthEvent = { at: number; src: HealthSource; msg: string; kind: HealthKind }
export type SourceRecord = {
  /** ms epoch of the last successful response */
  lastOk?: number
  /** ms epoch of the last failure, and why */
  lastFail?: number
  reason?: string
  /** ms epoch of the last data event received (NIP-66: a 30166 report) */
  lastEvent?: number
  /** latency samples (ms) in the rolling window: [at, ms] */
  lat: [number, number][]
}
export type HealthState = { sources: Partial<Record<HealthSource, SourceRecord>>; log: HealthEvent[] }

export const WINDOW_MS = 10 * 60_000
export const MAX_SAMPLES = 50
export const MAX_EVENTS = 40
export const STORAGE_KEY = 'nw.health.v1'

type KV = Pick<Storage, 'getItem' | 'setItem'>

/** The median of the samples taken within `WINDOW_MS` of `now` (null without any). */
export function p50(rec: SourceRecord | undefined, now: number): number | null {
  const v = (rec?.lat ?? [])
    .filter(([at]) => now - at <= WINDOW_MS)
    .map(([, ms]) => ms)
    .sort((a, b) => a - b)
  if (!v.length) return null
  const m = v.length >> 1
  return v.length % 2 ? v[m]! : Math.round((v[m - 1]! + v[m]!) / 2)
}

/** live while the last outcome is a success (or none yet); down when it is a failure within the window. */
export function stateOf(rec: SourceRecord | undefined, now: number): 'live' | 'down' {
  if (rec?.lastFail === undefined || now - rec.lastFail > WINDOW_MS) return 'live'
  return rec.lastOk !== undefined && rec.lastOk >= rec.lastFail ? 'live' : 'down'
}

function sanitize(raw: unknown): HealthState {
  const out: HealthState = { sources: {}, log: [] }
  if (!raw || typeof raw !== 'object') return out
  const r = raw as Partial<HealthState>
  const SRC = ['rest', 'cvm', 'nip66', 'local', 'router']
  const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : undefined)
  for (const [k, v] of Object.entries(r.sources ?? {})) {
    if (!SRC.includes(k) || !v || typeof v !== 'object') continue
    const s = v as SourceRecord
    out.sources[k as HealthSource] = {
      lastOk: num(s.lastOk),
      lastFail: num(s.lastFail),
      reason: typeof s.reason === 'string' ? s.reason.slice(0, 120) : undefined,
      lastEvent: num(s.lastEvent),
      lat: Array.isArray(s.lat)
        ? s.lat
            .filter((p) => Array.isArray(p) && num(p[0]) !== undefined && num(p[1]) !== undefined)
            .slice(-MAX_SAMPLES)
        : [],
    }
  }
  if (Array.isArray(r.log))
    out.log = r.log
      .filter(
        (e): e is HealthEvent =>
          !!e &&
          num(e.at) !== undefined &&
          SRC.includes(e.src) &&
          typeof e.msg === 'string' &&
          ['ok', 'warn', 'bad'].includes(e.kind),
      )
      .map((e) => ({ ...e, msg: e.msg.slice(0, 160) }))
      .slice(-MAX_EVENTS)
  return out
}

export interface HealthLog {
  get(): Readonly<HealthState>
  /** a successful response that took `ms`; `msg` (when given) is also logged */
  ok(src: HealthSource, ms: number, msg?: string, at?: number): void
  fail(src: HealthSource, reason: string, at?: number): void
  /** a capability moved from one source to the next */
  failover(cap: string, from: HealthSource, to: HealthSource | 'snapshot', at?: number): void
  /** a subscription (re)opened: `healthy` of `total` relays answered */
  refreshed(src: HealthSource, healthy: number, total: number, at?: number): void
  /** a data event arrived from the source */
  event(src: HealthSource, at?: number): void
  /** the log within the last 10 minutes, oldest first (the mockup's order) */
  recent(now?: number): HealthEvent[]
  subscribe(fn: (s: Readonly<HealthState>) => void): () => void
}

export function createHealthLog(storage: KV | null = null, clock: () => number = Date.now): HealthLog {
  let state: HealthState = { sources: {}, log: [] }
  try {
    const raw = storage?.getItem(STORAGE_KEY)
    if (raw) state = sanitize(JSON.parse(raw))
  } catch {
    /* unreadable: start empty */
  }
  const listeners = new Set<(s: Readonly<HealthState>) => void>()
  const rec = (src: HealthSource): SourceRecord => (state.sources[src] ??= { lat: [] })
  const trim = (now: number) => {
    state.log = state.log.filter((e) => now - e.at <= WINDOW_MS).slice(-MAX_EVENTS)
    for (const r of Object.values(state.sources))
      if (r) r.lat = r.lat.filter(([at]) => now - at <= WINDOW_MS).slice(-MAX_SAMPLES)
  }
  const commit = (now: number) => {
    trim(now)
    state = { sources: { ...state.sources }, log: [...state.log] }
    try {
      storage?.setItem(STORAGE_KEY, JSON.stringify(state))
    } catch {
      /* quota or privacy mode: memory only */
    }
    for (const l of listeners) l(state)
  }
  const log = (at: number, src: HealthSource, msg: string, kind: HealthKind) =>
    state.log.push({ at, src, msg, kind })

  return {
    get: () => state,
    ok(src, ms, msg, at = clock()) {
      const r = rec(src)
      r.lastOk = at
      if (Number.isFinite(ms) && ms >= 0) r.lat.push([at, Math.round(ms)])
      if (msg) log(at, src, msg, 'ok')
      commit(at)
    },
    fail(src, reason, at = clock()) {
      const r = rec(src)
      r.lastFail = at
      r.reason = reason
      log(at, src, reason, 'bad')
      commit(at)
    },
    failover(cap, from, to, at = clock()) {
      log(at, 'router', `${cap}: ${from} → ${to}`, 'warn')
      commit(at)
    },
    refreshed(src, healthy, total, at = clock()) {
      const kind: HealthKind = healthy === total ? 'ok' : healthy ? 'warn' : 'bad'
      log(at, src, `subscription refreshed · ${healthy}/${total} relays`, kind)
      if (!healthy) {
        const r = rec(src)
        r.lastFail = at
        r.reason = 'no relay answered'
      }
      commit(at)
    },
    event(src, at = clock()) {
      const r = rec(src)
      const prev = r.lastEvent
      r.lastEvent = at
      if (prev === undefined || at - prev >= 1000) commit(at) // a burst of reports writes once a second
    },
    recent(now = clock()) {
      return state.log.filter((e) => now - e.at <= WINDOW_MS)
    },
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
  }
}

let shared: HealthLog | null = null
/** The document's recorder (sessionStorage-backed in a browser). */
export function healthLog(): HealthLog {
  if (shared) return shared
  let storage: KV | null = null
  try {
    storage = typeof sessionStorage === 'undefined' ? null : sessionStorage
  } catch {
    storage = null
  }
  return (shared = createHealthLog(storage))
}
export const _resetHealthLog = () => void (shared = null)
