export type BreakerState = 'closed' | 'open' | 'half-open'
export type BreakerOptions = {
  failureThreshold: number
  cooldownMs: number
  maxCooldownMs: number
  paymentCooldownMs: number
}
export const BREAKER_DEFAULTS: BreakerOptions = {
  failureThreshold: 3,
  cooldownMs: 15_000,
  maxCooldownMs: 5 * 60_000,
  paymentCooldownMs: 60 * 60_000,
}

/** A circuit breaker for one (source, capability). Time is injected for deterministic tests. */
export class Breaker {
  state: BreakerState = 'closed'
  failures = 0
  openUntil = 0
  reason?: string
  private cooldown: number
  private probing = false

  constructor(
    private readonly opts: BreakerOptions = BREAKER_DEFAULTS,
    private readonly now: () => number = Date.now,
  ) {
    this.cooldown = opts.cooldownMs
  }

  /** May a request go through? Moves open → half-open once the cooldown has passed (one probe). */
  canRequest(): boolean {
    if (this.state === 'closed') return true
    if (this.state === 'open') {
      if (this.now() < this.openUntil) return false
      this.state = 'half-open'
      this.probing = false
    }
    if (this.probing) return false
    this.probing = true
    return true
  }

  success(): void {
    this.state = 'closed'
    this.failures = 0
    this.probing = false
    this.cooldown = this.opts.cooldownMs
    this.reason = undefined
  }

  /** `holdMs` forces an exact open period (Retry-After, payment); otherwise exponential backoff. */
  failure(reason: string, holdMs?: number): void {
    this.reason = reason
    this.probing = false
    this.failures++
    if (holdMs !== undefined || this.state === 'half-open' || this.failures >= this.opts.failureThreshold) {
      this.state = 'open'
      const ms = holdMs ?? this.cooldown
      this.openUntil = this.now() + ms
      if (holdMs === undefined) this.cooldown = Math.min(this.cooldown * 2, this.opts.maxCooldownMs)
    }
  }

  /** A sibling in the same correlated group failed: require a probe before trusting this one again. */
  suspect(): void {
    if (this.state === 'closed') {
      this.state = 'half-open'
      this.probing = false
    }
  }
}
