import { Breaker, BREAKER_DEFAULTS, type BreakerOptions } from './breakers.ts'
import { SourceError, type Capability, type DataSource, type SourceId } from './contract.ts'
import { HealthStore } from './health.ts'
import { CORRELATED_GROUPS } from './matrix.ts'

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

  async request<T>(cap: Capability, call: (s: DataSource) => Promise<T>): Promise<Routed<T>> {
    const skipped: Routed<T>['skipped'] = []
    for (const id of this.chain(cap)) {
      const b = this.breaker(id, cap)
      if (!b.canRequest()) {
        skipped.push({ source: id, reason: `breaker ${b.state}` })
        continue
      }
      try {
        const value = await call(this.sources.get(id)!)
        b.success()
        this.report(id, cap, b, this.now())
        return { source: id, value, skipped }
      } catch (e) {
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

  listRelays() {
    return this.request('relays.list', (s) => s.listRelays!())
  }
  relayState(url: string) {
    return this.request('relay.state', (s) => s.relayState!(url))
  }
  listMonitors() {
    return this.request('monitors.list', (s) => s.listMonitors!())
  }
}
