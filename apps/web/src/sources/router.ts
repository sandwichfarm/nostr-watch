import { Breaker, BREAKER_DEFAULTS, type BreakerOptions } from './breakers.ts'
import { SourceError, type Capability, type DataSource, type SourceId } from './contract.ts'
import { HealthStore } from './health.ts'
import { CORRELATED_GROUPS, NOT_OFFERED } from './matrix.ts'

export type RouterOptions = {
  sources: DataSource[]
  /** Sources the build allows (config `sources.enabled`, plus the snapshot baseline). */
  enabled: SourceId[]
  /** Preferred order (user pref within the build's enabled set; falls back to the default order). */
  order: SourceId[]
  breaker?: BreakerOptions
  now?: () => number
  groups?: readonly (readonly SourceId[])[]
}

export type Routed<T> = { source: SourceId; value: T; skipped: { source: SourceId; reason: string }[] }

/**
 * Checks a source's answer before it is used: return null to accept it, `{ empty: reason }` to fall through to the
 * next source without counting a failure (an empty list is not an outage), or `{ invalid: reason }` to fall through
 * and count it against the source (a schema mismatch). Every answer is checked; nothing unchecked reaches the UI.
 */
export type Accept<T> = (value: T, source: SourceId) => null | { empty: string } | { invalid: string }

/** A transport may finish late even after cancellation. Do not wait for it to release the chain. */
async function untilAbort<T>(response: Promise<T>, signal: AbortSignal) {
  let abort!: () => void
  const cancelled = new Promise<never>((_, reject) => {
    abort = () => reject(signal.reason)
    if (signal.aborted) abort()
    else signal.addEventListener('abort', abort, { once: true })
  })
  try {
    return await Promise.race([response, cancelled])
  } finally {
    signal.removeEventListener('abort', abort)
  }
}

export class NoSourceAvailable extends Error {
  constructor(
    readonly capability: Capability,
    readonly skipped: { source: SourceId; reason: string }[],
  ) {
    super(
      `no source available for ${capability}: ${skipped.map((s) => `${s.source} (${s.reason})`).join(', ')}`,
    )
  }
}

/**
 * Capability-based routing with per-(source, capability) breakers (architecture/failover.md).
 * - 402 → the endpoint is "unavailable" for a long hold (premium endpoints may exist later).
 * - 429 → open exactly for Retry-After.
 * - Other failures → backoff; siblings in a correlated group (rest + cvm) are marked suspect.
 */
export class SourceRouter {
  readonly health = new HealthStore()
  private breakers = new Map<string, Breaker>()
  private sources: Map<SourceId, DataSource>
  private enabled: Set<SourceId>
  private order: SourceId[]
  private readonly now: () => number

  constructor(private readonly opts: RouterOptions) {
    this.sources = new Map(opts.sources.map((s) => [s.id, s]))
    this.enabled = new Set(opts.enabled)
    this.order = opts.order
    this.now = opts.now ?? Date.now
  }

  /** User reorder/disable, always clamped to what the build enabled. */
  setPreferences(order: SourceId[], disabled: SourceId[] = []): void {
    this.order = order.filter((s) => this.opts.enabled.includes(s))
    this.enabled = new Set(this.opts.enabled.filter((s) => !disabled.includes(s)))
  }

  breaker(source: SourceId, cap: Capability): Breaker {
    const k = `${source}:${cap}`
    let b = this.breakers.get(k)
    if (!b) {
      b = new Breaker(this.opts.breaker ?? BREAKER_DEFAULTS, this.now)
      this.breakers.set(k, b)
    }
    return b
  }

  /** The candidate chain for a capability, in preference order; the snapshot is always last. */
  chain(cap: Capability): SourceId[] {
    const ids = [...this.order, ...this.opts.enabled.filter((s) => !this.order.includes(s))]
    if (this.sources.has('snapshot') && !ids.includes('snapshot')) ids.push('snapshot')
    return ids.filter(
      (id) => (id === 'snapshot' || this.enabled.has(id)) && this.sources.get(id)?.capabilities.has(cap),
    )
  }

  async request<T>(
    cap: Capability,
    call: (s: DataSource) => Promise<T>,
    accept: Accept<T> = () => null,
    signal?: AbortSignal,
  ): Promise<Routed<T>> {
    const skipped: Routed<T>['skipped'] = []
    const chain = this.chain(cap)
    // the slots a backend does not offer, in the visitor's order, are named (never probed)
    for (const id of this.order)
      if (!chain.includes(id) && this.enabled.has(id) && NOT_OFFERED[id]?.[cap])
        skipped.push({ source: id, reason: NOT_OFFERED[id]![cap]! })
    for (const id of chain) {
      signal?.throwIfAborted()
      const b = this.breaker(id, cap)
      if (!b.canRequest()) {
        skipped.push({ source: id, reason: `breaker ${b.state}` })
        continue
      }
      try {
        const response = call(this.sources.get(id)!)
        const value = signal ? await untilAbort(response, signal) : await response
        signal?.throwIfAborted()
        const verdict = accept(value, id)
        if (verdict && 'invalid' in verdict) throw new SourceError(`${id}: ${verdict.invalid}`, 'invalid')
        if (verdict && 'empty' in verdict) {
          b.success() // reachable and well-formed, just nothing to offer: no failure, but the next source is asked
          this.report(id, cap, b, this.now())
          skipped.push({ source: id, reason: verdict.empty })
          continue
        }
        b.success()
        this.report(id, cap, b, this.now())
        return { source: id, value, skipped }
      } catch (e) {
        signal?.throwIfAborted()
        const err =
          e instanceof SourceError ? e : new SourceError(String((e as Error)?.message ?? e), 'unavailable')
        if (err.kind === 'payment')
          b.failure('payment required', (this.opts.breaker ?? BREAKER_DEFAULTS).paymentCooldownMs)
        else if (err.kind === 'rate-limit')
          b.failure('rate limited', err.retryAfterMs ?? (this.opts.breaker ?? BREAKER_DEFAULTS).cooldownMs)
        else {
          b.failure(err.message)
          for (const g of this.opts.groups ?? CORRELATED_GROUPS)
            if (g.includes(id)) for (const sib of g) if (sib !== id) this.breaker(sib, cap).suspect()
        }
        this.report(id, cap, b)
        for (const g of this.opts.groups ?? CORRELATED_GROUPS)
          if (g.includes(id))
            for (const sib of g)
              if (sib !== id && this.breakers.has(`${sib}:${cap}`))
                this.report(sib, cap, this.breaker(sib, cap))
        skipped.push({ source: id, reason: err.message })
      }
    }
    throw new NoSourceAvailable(cap, skipped)
  }

  private report(source: SourceId, capability: Capability, b: Breaker, lastOk?: number) {
    const prev = this.health.get()[`${source}:${capability}`]
    this.health.set({ source, capability, state: b.state, reason: b.reason, lastOk: lastOk ?? prev?.lastOk })
  }

  /**
   * Current relay state. The API and CVM judge freshness server-side and answer the whole list, so an empty list
   * from them falls through; NIP-66 answers what changed since the snapshot, where empty is a valid answer.
   */
  listRelays(signal?: AbortSignal) {
    return this.request(
      'relays.list',
      (s) => s.listRelays!(signal),
      (v, id) =>
        !Array.isArray(v)
          ? { invalid: 'not a list' }
          : !v.length && (id === 'rest' || id === 'cvm')
            ? { empty: 'empty relay list' }
            : null,
      signal,
    )
  }
  relayState(url: string, signal?: AbortSignal) {
    return this.request('relay.state', (s) => s.relayState!(url, signal), undefined, signal)
  }
  listMonitors() {
    return this.request('monitors.list', (s) => s.listMonitors!())
  }
  relayHistory(url: string) {
    return this.request(
      'relay.history',
      (s) => s.relayHistory!(url),
      (h) => (h ? null : { empty: 'no history for this relay' }),
    )
  }
}
