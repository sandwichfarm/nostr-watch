import { writable } from 'svelte/store'
import { prefs } from '../prefs/store.ts'
import { LIMITS, ProbePool, type ProbeWorker } from './pool.ts'
import type { Mode } from './modes.ts'
import { listTargets, probeTarget, probeTargets, type Candidate } from './targets.ts'
import { EVERY } from './every.ts'
import { reachable, type Probe } from './protocol.ts'
import { FEE_KEYS, LIMIT_KEYS, type RelayRow } from '../table/row.ts'

export type { Mode } from './modes.ts'
export const MODES: Record<Mode, string> = {
  fallback: 'only when live sources are unavailable, or when you ask',
  opportunistic: 'check relays as you visit their pages',
  passive: 'check every relay over time, starting one every two seconds',
  exhaustive: `check every relay now, up to ${LIMITS.exhaustive.workers * LIMITS.exhaustive.sockets} connections at once`,
  lists: 'check only the relays in the lists you choose',
}
const MINUTE = 60_000
/** Results last a day, or until their next check when that is further away. */
const keepMs = () => Math.max(EVERY.default, everyMinutes()) * MINUTE
/** Local tests that stand in for live sources have to stay current, whatever the chosen frequency. */
const FALLBACK_MS = 10 * MINUTE
const CACHE = 'nw.local-tests.v2'
/** One cache for anonymous visits and one per account, so neither shows the other's relays. */
const cacheKey = (account: string) => (account ? `${CACHE}:${account}` : CACHE)
const everyMinutes = () => prefs().get('local.every') as number
const chosenLists = () => prefs().get('local.lists') as string[]

const PERMISSION = 'nw.local-probes.permission.v1'
type Consent = {
  reason: Mode | 'manual' | 'network' | 'sweep'
  url?: string
  count?: number
  lists?: boolean
}

function remembered() {
  try {
    return localStorage.getItem(PERMISSION) === 'allow'
  } catch {
    return false
  }
}

const fallbackEnabled = () => prefs().get('sources.failover') !== false && prefs().get('table.live') !== false

const isSupplemental = (reason: Consent['reason']) =>
  reason === 'opportunistic' || reason === 'passive' || reason === 'exhaustive' || reason === 'lists'

export type LocalState = {
  consent: Consent | null
  remembered: boolean
  outage: boolean
  mode: Mode
  /** The approved lists, and their relays. Both are empty outside lists mode. */
  lists: readonly string[]
  listed: ReadonlySet<string>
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
    consent: null,
    remembered: false,
    outage: false,
    mode: 'fallback',
    lists: [],
    listed: new Set(),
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

function readCache(account: string, blocked: ReadonlySet<string>): Map<string, Probe> {
  const rows = new Map<string, Probe>()
  const keep = keepMs()
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(cacheKey(account)) ?? '[]')
    if (Array.isArray(saved))
      for (const p of saved.slice(-10000)) {
        if (
          !p ||
          !probeTarget(p.url) ||
          p.url !== probeTarget(p.url) ||
          blocked.has(p.url) ||
          !Number.isFinite(p.at) ||
          Date.now() - p.at > keep ||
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

/** A tab that was still open after a sign-out may have saved that account's results again. */
function dropOtherAccounts(account: string) {
  try {
    for (const key of Object.keys(localStorage))
      if (key.startsWith(`${CACHE}:`) && key !== cacheKey(account)) localStorage.removeItem(key)
  } catch {
    /* memory only */
  }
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
  private catalogRows?: WeakRef<RelayRow[]>
  private network: Candidate[] = []
  private lists: ReadonlyMap<string, readonly string[]> = new Map()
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
  private approved?: () => void
  private onFallback?: () => void
  private singleFallback?: { url: string; allowed: boolean }
  private early?: { url: string; manual: boolean; onStart?: () => void }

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
      mode === 'opportunistic' || mode === 'lists' ? 'fallback' : mode,
    )
    pool.onProgress = progress
    return pool
  }

  private save() {
    clearTimeout(this.saveTimer)
    this.saveTimer = undefined
    if (!this.started) return
    this.merge()
    try {
      const rows = [...this.checks.values()]
      if (rows.length) localStorage.setItem(cacheKey(this.account), JSON.stringify(rows.slice(-10000)))
    } catch {
      /* quota or private browsing */
    }
  }

  /** Keep the newest result per relay, so two open tabs add to one cache. */
  private merge() {
    for (const [url, p] of readCache(this.account, this.state.blocked))
      if (p.at > (this.checks.get(url)?.at ?? 0)) this.checks.set(url, p)
  }

  private forget(account: string) {
    clearTimeout(this.saveTimer)
    this.saveTimer = undefined
    this.checks.clear()
    try {
      localStorage.removeItem(cacheKey(account))
    } catch {
      /* memory only */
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

  /** Only a positive answer can be remembered. This key never travels in exported preferences. */
  private permit(consent: Consent, run: () => void) {
    // A background source retry must never replace the action the visitor is reading about.
    if (this.state.consent) return
    if (this.state.remembered) return run()
    this.approved = run
    this.notify({ consent })
  }

  allowProbes(remember: boolean) {
    const run = this.approved
    if (!run) return
    this.approved = undefined
    if (remember) {
      try {
        localStorage.setItem(PERMISSION, 'allow')
      } catch {
        // Storage can be unavailable. The visitor still approved this action.
      }
    }
    this.notify({ consent: null, remembered: this.state.remembered || (remember && remembered()) })
    run()
  }

  declineProbes(error = this.state.error) {
    const request = this.state.consent
    if (!request) return
    this.approved = undefined
    this.notify({ consent: null, error })
    // Both the preferences drawer and imports can request a mode. Restore the last active
    // choice if the visitor cancels. A cancelled resume keeps the selected mode paused.
    if (this.started && isSupplemental(request.reason) && prefs().get('local.mode') === request.reason) {
      prefs().set('local.mode', this.state.mode)
      // Keep running with the lists that were approved. Outside lists mode the choice can wait in the menu.
      if (this.state.mode === 'lists') prefs().set('local.lists', [...this.state.lists])
    }
  }

  forgetPermission() {
    try {
      localStorage.removeItem(PERMISSION)
    } catch {
      // Always stop current work even when browser storage is unavailable.
    }
    this.stop()
    this.notify({ remembered: false })
  }

  private get ready() {
    return !this.loadingNetwork && (this.started || typeof window === 'undefined')
  }

  private afterRestore() {
    if (!this.ready) return
    const early = this.early
    this.early = undefined
    if (this.started && this.state.mode !== 'lists' && prefs().get('local.mode') === 'lists')
      this.configure('lists')
    if (early) this.check(early.url, early.manual, early.onStart)
    if (this.state.outage && !this.state.fallback && !this.state.stopped) this.requestFallback()
    if (this.current) this.visit(this.current)
  }

  start() {
    if (this.started || typeof window === 'undefined') return
    this.started = true
    dropOtherAccounts(this.account)
    this.merge()
    this.notify({ remembered: remembered() })
    const update = () => this.configure(prefs().get('local.mode') as Mode)
    prefs().subscribe((values, keys) => {
      // Stop automatic fallback immediately, even if a remote retry is still outstanding.
      if (
        values['sources.failover'] === false ||
        values['table.live'] === false ||
        keys.some(
          (key) => key === 'sources.order' || key === 'sources.enabled' || key === 'monitors.selected',
        )
      )
        this.useFallback(false)
      if (keys.includes('local.mode') || keys.includes('local.lists')) update()
      if (keys.includes('local.every')) {
        this.schedule()
        this.notify()
      }
    })
    window.addEventListener('storage', (event) => {
      if (event.key === cacheKey(this.account)) {
        // Another tab finished some checks, or cleared them all.
        if (event.newValue === null) this.checks.clear()
        else this.merge()
        this.notify()
      }
      if (event.key !== PERMISSION && event.key !== null) return
      const allowed = remembered()
      if (!allowed && this.state.remembered) this.stop()
      this.notify({ remembered: allowed })
    })
    window.addEventListener('pagehide', () => this.save())
    setInterval(() => {
      if (!document.hidden) this.schedule()
      // A result that is due stays on screen until its new check finishes.
      const keep = keepMs()
      for (const [url, p] of this.checks)
        if (Date.now() - p.at > keep && !this.pool.has(url)) this.checks.delete(url)
      this.notify()
    }, 60_000)
    update()
    this.afterRestore()
  }

  configure(mode: Mode) {
    if (this.state.consent && this.state.consent.reason !== mode) this.declineProbes()
    if (mode === 'lists') return this.configureLists()
    if (mode === this.state.mode) return
    if (mode === 'fallback') this.activate(mode)
    else this.permit({ reason: mode }, () => this.activate(mode))
  }

  private configureLists() {
    // The lists belong to an account. Wait until it is restored, without giving up the choice.
    if (!this.account || this.loadingNetwork) return
    const chosen = chosenLists()
    const { mode, lists, stopped } = this.state
    const active = mode === 'lists'
    if (!chosen.length) {
      if (this.started) prefs().set('local.mode', active ? 'fallback' : mode)
      return
    }
    const added = chosen.some((key) => !lists.includes(key))
    if (active && !added && chosen.length === lists.length) return
    if (active && !added && !stopped) this.activate('lists')
    else this.permit({ reason: 'lists' }, () => this.activate('lists'))
  }

  /** Monitor exactly these lists. Choosing the paused ones again resumes them. */
  useLists(keys: string[]) {
    const same = keys.length === this.state.lists.length && keys.every((k) => this.state.lists.includes(k))
    if (this.state.mode === 'lists' && same) return this.resume()
    prefs().set('local.lists', keys)
    prefs().set('local.mode', 'lists')
  }

  private activate(mode: Mode) {
    this.generation++
    this.pool.stop()
    const lists = mode === 'lists' ? chosenLists() : []
    const listed = listTargets(this.lists, lists, this.state.blocked)
    this.state = { ...this.state, mode, lists, listed, stopped: false, error: '' }
    this.pool = this.newPool()
    this.schedule()
    if (this.current && mode !== 'fallback') this.visit(this.current)
    this.notify()
  }

  setCatalog(rows: RelayRow[]) {
    if (this.catalogRows?.deref() === rows) return
    this.catalogRows = new WeakRef(rows)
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
  setNetwork(
    account: string,
    urls: string[],
    blocked: ReadonlySet<string>,
    loading = false,
    lists: ReadonlyMap<string, readonly string[]> = new Map(),
  ) {
    const switched = this.account !== account
    const sameLists = JSON.stringify([...lists]) === JSON.stringify([...this.lists])
    const wasLoading = this.loadingNetwork
    this.loadingNetwork = loading
    const newlyBlocked = [...blocked].some((url) => !this.state.blocked.has(url))
    if (
      !switched &&
      !newlyBlocked &&
      sameLists &&
      wasLoading === loading &&
      this.state.blocked.size === blocked.size &&
      urls.length === this.network.length &&
      urls.every((url, i) => this.network[i]?.url === url)
    )
      return
    const request = this.state.consent
    // A one-shot check only covers the destinations shown at the time of the request.
    if (
      request &&
      (switched ||
        request.reason === 'network' ||
        request.reason === 'sweep' ||
        (request.url && blocked.has(request.url)))
    )
      this.declineProbes()
    const next = new Set(urls)
    const listed = listTargets(lists, this.state.lists, blocked)
    const removed =
      this.network.some((item) => !next.has(item.url) && this.pool.has(item.url)) ||
      [...this.state.listed].some((url) => !listed.has(url) && this.pool.has(url))
    if (switched || newlyBlocked || removed) {
      this.generation++
      this.pool.stop()
      if (switched) {
        if (this.started) this.early = undefined
        this.singleFallback = undefined
        if (!this.state.remembered && (this.state.mode !== 'fallback' || this.state.fallback))
          this.state = { ...this.state, stopped: true, fallback: false }
        // Signing in keeps the anonymous results for later. Signing out leaves nothing of the account.
        const previous = this.account
        if (previous) this.forget(previous)
        else {
          this.save()
          this.checks.clear()
        }
        this.account = account
        if (previous) this.forgetLists()
      }
    }
    for (const url of blocked) this.checks.delete(url)
    this.lists = lists
    this.state = { ...this.state, blocked, listed }
    if (switched && this.started) this.merge()
    this.network = urls.map((url) => ({ url }))
    this.rebuild()
    if (wasLoading && !loading) this.afterRestore()
  }

  /** Another account's lists share the same keys, so a choice never carries over. */
  private forgetLists() {
    if (this.state.mode === 'lists')
      this.state = { ...this.state, mode: 'fallback', lists: [], listed: new Set(), stopped: false }
    if (prefs().get('local.mode') === 'lists') prefs().set('local.mode', 'fallback')
    prefs().set('local.lists', [])
  }

  private rebuild() {
    this.targets = probeTargets([...this.network, ...this.catalog], this.state.blocked)
    this.schedule()
    this.notify()
  }

  private schedule() {
    if (this.state.stopped || this.state.error || !this.ready) return
    if (this.state.mode === 'lists') return this.queue([...this.state.listed])
    const full = this.state.mode === 'exhaustive' || this.state.mode === 'passive'
    if (!full && !this.state.fallback) return
    if (!this.catalog.length && this.started) void this.ensureCatalog()
    this.queue(this.targets)
  }

  private endVisit() {
    const previous = this.singleFallback
    this.singleFallback = undefined
    if (previous?.allowed && this.pool.dropQueued(previous.url)) this.notify()
  }

  // Remember a refusal until the source recovers so polling
  // and catalog refreshes don't open the dialog again. The visitor can retry explicitly.
  useFallback(active: boolean, onStart?: () => void) {
    if (!active || !fallbackEnabled()) {
      this.endVisit()
      if (this.early && !this.early.manual) this.early = undefined
      if (this.state.consent?.reason === 'fallback') this.declineProbes()
      if (!this.state.outage) return
      this.onFallback = undefined
      if (this.state.fallback && (this.state.mode === 'fallback' || this.state.mode === 'opportunistic'))
        this.pool.stop()
      this.notify({ outage: false, fallback: false })
      return
    }
    if (this.state.outage) return
    this.onFallback = onStart
    this.notify({ outage: true })
    if (!this.state.stopped) this.requestFallback()
  }

  requestFallback() {
    if (!this.ready || !this.state.outage || this.state.fallback || !fallbackEnabled()) return
    const run = () => {
      if (!this.state.outage || !fallbackEnabled()) return
      this.onFallback?.()
      this.onFallback = undefined
      this.notify({ fallback: true, stopped: false, error: '' })
      this.schedule()
    }
    // The chosen lists are approved already, and an outage never widens them.
    if (this.state.mode === 'lists' && !this.state.stopped) run()
    else this.permit({ reason: 'fallback', lists: this.state.mode === 'lists' }, run)
  }

  visit(value?: string) {
    const url = value ? (probeTarget(value) ?? undefined) : undefined
    if (this.current !== url) {
      if (this.state.consent?.url && this.state.consent.url !== url) this.declineProbes()
      if (this.singleFallback?.url !== url) this.endVisit()
      this.current = url
    }
    // A directory outage says nothing about the next address. Only its own
    // source chain may request fallback for a visit outside the directory.
    const { mode, listed, stopped } = this.state
    if (url && this.ready && !stopped && (mode === 'lists' ? listed.has(url) : mode !== 'fallback'))
      this.queue([url], true)
  }

  private fresh(url: string, within: number, now = Date.now()) {
    return now - (this.checks.get(url)?.at ?? -Infinity) < within
  }

  private queue(
    urls: string[],
    priority = false,
    force = false,
    within = this.state.fallback ? FALLBACK_MS : everyMinutes() * MINUTE,
  ) {
    if (!this.ready) return
    const now = Date.now()
    const ready = urls.filter(
      (url) =>
        !this.state.blocked.has(url) &&
        (priority || !this.pool.has(url)) &&
        (force || !this.fresh(url, within, now)),
    )
    if (ready.length) {
      this.pool.enqueue(ready, priority)
      this.notify()
    }
  }

  check(value: string, manual = true, onStart?: () => void) {
    const url = probeTarget(value)
    if (!url || this.state.blocked.has(url)) return
    if (
      !manual &&
      (!fallbackEnabled() || this.state.stopped || this.pool.has(url) || this.fresh(url, FALLBACK_MS))
    )
      return
    if (!this.ready) {
      // A server-rendered button can be pressed before the active account's blocklist arrives.
      if (manual || !this.early) this.early = { url, manual, onStart }
      return
    }
    if (!manual) {
      if (this.singleFallback?.url === url) {
        if (this.singleFallback.allowed) this.queue([url], true, false, FALLBACK_MS)
        return
      }
      if (this.state.consent) return
      this.singleFallback = { url, allowed: false }
    }
    this.permit({ reason: manual ? 'manual' : 'fallback', url }, () => {
      if (!manual) {
        if (!fallbackEnabled() || this.state.stopped) return
        this.singleFallback = { url, allowed: true }
      }
      if (this.state.blocked.has(url)) return
      onStart?.()
      this.notify({ error: '' })
      this.queue([url], true, manual, FALLBACK_MS)
    })
  }

  resume() {
    if (!this.state.stopped) return
    const { mode } = this.state
    if (mode !== 'fallback') this.permit({ reason: mode }, () => this.activate(mode))
    else if (this.state.outage) this.requestFallback()
    else this.notify({ stopped: false })
  }

  checkNetwork() {
    if (!this.ready || !this.account) return
    const mine = new Set(this.network.map((item) => probeTarget(item.url)))
    const targets = this.targets.filter((url) => mine.has(url))
    if (!targets.length) return
    this.permit({ reason: 'network', count: targets.length }, () => {
      this.notify({ error: '' })
      this.queue(targets, true, true)
    })
  }

  async sweep() {
    if (!this.ready) return
    const generation = this.generation
    if (this.state.mode !== 'lists') await this.ensureCatalog()
    const targets = this.state.mode === 'lists' ? [...this.state.listed] : this.targets
    if (generation !== this.generation || !targets.length) return
    this.permit({ reason: 'sweep', count: targets.length }, () => {
      this.notify({ error: '' })
      this.queue(targets, false, true)
    })
  }

  cancelPending() {
    this.generation++
    this.early = undefined
    this.endVisit()
    this.declineProbes()
  }

  stop() {
    this.cancelPending()
    this.pool.stop()
    this.notify({ stopped: true, fallback: false })
  }

  clear() {
    this.stop()
    this.forget(this.account)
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
