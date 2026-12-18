import { writable } from 'svelte/store'
import { prefs } from '../prefs/store.ts'
import { LIMITS, ProbePool, type Pace, type ProbeWorker } from './pool.ts'
import { probeTarget, probeTargets, type Candidate } from './targets.ts'
import { reachable, type Probe } from './protocol.ts'
import { FEE_KEYS, LIMIT_KEYS, type RelayRow } from '../table/row.ts'

export type Mode = Pace | 'opportunistic'
export const MODES: Record<Mode, string> = {
  fallback: 'only when live sources are unavailable, or when you ask',
  opportunistic: 'check relays as you visit their pages',
  passive: 'check every relay over time, starting one every two seconds',
  exhaustive: `check every relay now, up to ${LIMITS.exhaustive.workers * LIMITS.exhaustive.sockets} connections at once`,
}
const HISTORY_MS = 60 * 60_000
const FRESH_MS = 10 * 60_000
const CACHE = 'nw.local-tests.v1'

export type LocalState = {
  mode: Mode
  fallback: boolean
  stopped: boolean
  error: string
  pending: number
  active: number
  total: number
  results: ReadonlyMap<string, Probe>
  blocked: ReadonlySet<string>
}

function initial(): LocalState {
  return {
    mode: 'fallback',
    fallback: false,
    stopped: false,
    error: '',
    pending: 0,
    active: 0,
    total: 0,
    results: new Map(),
    blocked: new Set(),
  }
}

export function snapshotCandidates(rows: RelayRow[]): Candidate[] {
  return rows.map(({ url, name, description, software, nips, info, contact }) => ({
    url,
    // Require actual identifying metadata. A shared software family or NIP list alone is common.
    fingerprint:
      info?.nip11 && name && (description || contact)
        ? JSON.stringify([
            name,
            description,
            contact,
            software.url,
            software.family,
            software.version,
            [...nips].sort((a, b) => a - b),
            LIMIT_KEYS.map((k) => info.limits?.[k]),
            FEE_KEYS.map((k) => info.fees?.[k]),
          ])
        : info?.nip11 === false
          ? null
          : undefined,
  }))
}

function readCache(): Map<string, Probe> {
  const rows = new Map<string, Probe>()
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(CACHE) ?? '[]')
    if (Array.isArray(saved))
      for (const p of saved.slice(-10000)) {
        if (
          !p ||
          !probeTarget(p.url) ||
          p.url !== probeTarget(p.url) ||
          !Number.isFinite(p.at) ||
          Date.now() - p.at > HISTORY_MS ||
          Date.now() < p.at ||
          !['online', 'restricted', 'timeout', 'failed'].includes(p.outcome) ||
          ![p.open, p.read, p.events].every((n) => n === null || (Number.isSafeInteger(n) && n >= 0))
        )
          continue
        rows.set(p.url, p)
      }
  } catch {
    /* memory only */
  }
  return rows
}

function browserWorker(): ProbeWorker {
  return new Worker(new URL('../workers/local-probe.worker.ts', import.meta.url), { type: 'module' })
}

/** One monitor per tab, shared by the persistent header and all the islands. */
export class LocalMonitor {
  private state = initial()
  private view = writable(this.state)
  readonly subscribe = this.view.subscribe
  private checks = new Map<string, Probe>()
  private catalog: Candidate[] = []
  private network: Candidate[] = []
  private targets: string[] = []
  private pool: ProbePool
  private notifyTimer?: ReturnType<typeof setTimeout>
  private saveTimer?: ReturnType<typeof setTimeout>
  private started = false
  private current?: string
  private load?: Promise<void>
  private account = ''
  private loadingNetwork = false
  private generation = 0

  constructor(private create = browserWorker) {
    this.pool = this.newPool()
  }

  private newPool() {
    const { mode } = this.state
    // Show connections awaiting reads even when no relay has answered yet. Coalesce
    // progress and result updates, then flush immediately when the queue drains.
    const progress = () => {
      if (this.pool.pending) this.notifyTimer ??= setTimeout(() => this.notify(), 150)
      else this.notify()
    }
    const pool = new ProbePool(
      this.create,
      (probe) => {
        this.checks.set(probe.url, probe)
        progress()
        this.saveTimer ??= setTimeout(() => this.save(), 1500)
      },
      () => this.notify({ error: 'could not start the local worker. retry to resume checks.' }),
      mode === 'opportunistic' ? 'fallback' : mode,
    )
    pool.onProgress = progress
    return pool
  }

  private save() {
    clearTimeout(this.saveTimer)
    this.saveTimer = undefined
    try {
      // A signed-in network must never outlive sign-out or appear in a later anonymous session.
      if (!this.account)
        sessionStorage.setItem(CACHE, JSON.stringify([...this.checks.values()].slice(-10000)))
    } catch {
      /* quota or private browsing */
    }
  }

  private notify(change: Partial<LocalState> = {}) {
    clearTimeout(this.notifyTimer)
    this.notifyTimer = undefined
    this.state = {
      ...this.state,
      ...change,
      pending: this.pool.pending,
      active: this.pool.active,
      results: this.checks,
      total: this.targets.length,
    }
    this.view.set(this.state)
  }

  start() {
    if (this.started || typeof window === 'undefined') return
    this.started = true
    if (!this.account) this.checks = readCache()
    const update = () => this.configure(prefs().get('local.mode') as Mode)
    prefs().subscribe((values, keys) => {
      // Stop automatic fallback immediately, even if a remote retry is still outstanding.
      if (values['sources.failover'] === false || values['table.live'] === false) this.useFallback(false)
      if (keys.includes('local.mode')) update()
    })
    window.addEventListener('pagehide', () => this.save())
    setInterval(() => {
      for (const [url, p] of this.checks) if (Date.now() - p.at > HISTORY_MS) this.checks.delete(url)
      if (!document.hidden && !this.pool.pending) this.schedule()
      this.notify()
    }, 60_000)
    update()
    this.schedule()
    this.notify()
  }

  configure(mode: Mode) {
    if (mode === this.state.mode && !this.state.stopped) return
    this.generation++
    this.pool.stop()
    this.state = { ...this.state, mode, stopped: false, error: '' }
    this.pool = this.newPool()
    this.schedule()
    if (this.current && mode !== 'fallback') this.visit(this.current)
    this.notify()
  }

  setCatalog(rows: RelayRow[]) {
    this.catalog = snapshotCandidates(rows)
    this.rebuild()
  }

  async ensureCatalog() {
    if (this.catalog.length) return
    this.load ??= (async () => {
      const [res, { toRows }] = await Promise.all([fetch('/relays/data.json'), import('../table/row.ts')])
      if (!res.ok) throw new Error()
      const rows = toRows((await res.json()).data)
      if (!this.catalog.length) this.setCatalog(rows)
    })().catch(() => {
      this.load = undefined
      if (!this.targets.length)
        this.notify({ error: 'relay directory unavailable. you can still check a relay by address.' })
    })
    return this.load
  }

  /** Cancel pending work and forget the previous network on sign-out or account switch. */
  setNetwork(account: string, urls: string[], blocked: ReadonlySet<string>, loading = false) {
    const switched = this.account !== account
    const wasLoading = this.loadingNetwork
    this.loadingNetwork = loading
    const newlyBlocked = [...blocked].some((url) => !this.state.blocked.has(url))
    if (
      !switched &&
      !newlyBlocked &&
      wasLoading === loading &&
      this.state.blocked.size === blocked.size &&
      urls.length === this.network.length &&
      urls.every((url, i) => this.network[i]?.url === url)
    )
      return
    const next = new Set(urls)
    const removed = this.network.some((item) => !next.has(item.url) && this.pool.has(item.url))
    if (switched || newlyBlocked || removed) {
      this.generation++
      this.pool.stop()
      if (switched) {
        this.checks.clear()
        try {
          sessionStorage.removeItem(CACHE)
        } catch {
          /* memory only */
        }
      }
    }
    this.account = account
    for (const url of blocked) this.checks.delete(url)
    this.state = { ...this.state, blocked }
    this.network = urls.map((url) => ({ url }))
    this.rebuild()
    if (wasLoading && !loading && this.current) this.visit(this.current)
  }

  private rebuild() {
    this.targets = probeTargets([...this.network, ...this.catalog], this.state.blocked)
    this.schedule()
    this.notify()
  }

  private schedule() {
    if (this.state.stopped || this.state.error || this.loadingNetwork) return
    if (typeof window !== 'undefined' && !this.started) return
    const full = this.state.mode === 'exhaustive' || this.state.mode === 'passive'
    if (!full && !this.state.fallback) return
    if (!this.catalog.length && this.started) void this.ensureCatalog()
    this.queue(this.targets)
  }

  useFallback(active: boolean) {
    if (this.state.fallback === active) return
    if (!active && (this.state.mode === 'fallback' || this.state.mode === 'opportunistic')) this.pool.stop()
    this.state = { ...this.state, fallback: active }
    this.schedule()
    this.notify()
  }

  visit(value?: string) {
    this.current = value ? (probeTarget(value) ?? undefined) : undefined
    if (
      this.current &&
      !this.loadingNetwork &&
      !this.state.stopped &&
      (this.state.mode !== 'fallback' || this.state.fallback)
    )
      this.queue([this.current], true)
  }

  private queue(urls: string[], priority = false, force = false) {
    const now = Date.now()
    const ready = urls.filter(
      (url) =>
        !this.state.blocked.has(url) &&
        (priority || !this.pool.has(url)) &&
        (force || now - (this.checks.get(url)?.at ?? -Infinity) >= FRESH_MS),
    )
    if (ready.length) {
      this.pool.enqueue(ready, priority)
      this.notify()
    }
  }

  check(value: string, manual = true) {
    const url = probeTarget(value)
    if (!url || this.state.blocked.has(url) || (!manual && (this.state.stopped || this.loadingNetwork)))
      return
    this.notify({ error: '' })
    this.queue([url], true, manual)
  }

  resume() {
    this.configure(this.state.mode)
  }

  checkNetwork() {
    if (this.loadingNetwork || !this.account) return
    this.notify({ stopped: false, error: '' })
    const mine = new Set(this.network.map((item) => probeTarget(item.url)))
    this.queue(
      this.targets.filter((url) => mine.has(url)),
      true,
      true,
    )
  }

  async sweep() {
    const generation = this.generation
    this.notify({ stopped: false, error: '' })
    await this.ensureCatalog()
    if (generation === this.generation && !this.state.stopped) this.queue(this.targets, false, true)
  }

  stop() {
    this.generation++
    this.pool.stop()
    this.notify({ stopped: true })
  }

  clear() {
    this.stop()
    this.checks.clear()
    this.save()
    this.notify()
  }

  busy(value: string) {
    return this.pool.has(probeTarget(value) ?? '')
  }
}

export const localMonitor = new LocalMonitor()

export function localResult(state: LocalState, url: string) {
  return state.results.get(probeTarget(url) ?? '')
}

export function summary(state: LocalState) {
  const all = [...state.results.values()]
  const online = all.filter(reachable)
  const times = online.flatMap((p) => p.open ?? []).sort((a, b) => a - b)
  return {
    checked: all.length,
    reachable: online.length,
    failed: all.length - online.length,
    last: all.reduce((at, row) => Math.max(at, row.at), 0),
    median: times.length
      ? Math.round((times[Math.floor((times.length - 1) / 2)]! + times[Math.floor(times.length / 2)]!) / 2)
      : null,
  }
}
