import type { BreakerState } from './breakers.ts'
import type { Capability, SourceId } from './contract.ts'

export type HealthEntry = {
  source: SourceId
  capability: Capability
  state: BreakerState
  reason?: string
  lastOk?: number
}
export type Health = Record<string, HealthEntry>

/** A tiny observable for the status bar. No rxjs dependency; listeners get the full map. */
export class HealthStore {
  private value: Health = {}
  private listeners = new Set<(h: Health) => void>()

  get(): Health {
    return this.value
  }
  set(entry: HealthEntry): void {
    const key = `${entry.source}:${entry.capability}`
    const prev = this.value[key]
    if (prev && prev.state === entry.state && prev.reason === entry.reason && prev.lastOk === entry.lastOk)
      return
    this.value = { ...this.value, [key]: entry }
    for (const l of this.listeners) l(this.value)
  }
  subscribe(fn: (h: Health) => void): () => void {
    this.listeners.add(fn)
    fn(this.value)
    return () => this.listeners.delete(fn)
  }
  /** Summary per source: the worst state across its capabilities. */
  bySource(): Partial<Record<SourceId, BreakerState>> {
    const rank: Record<BreakerState, number> = { closed: 0, 'half-open': 1, open: 2 }
    const out: Partial<Record<SourceId, BreakerState>> = {}
    for (const e of Object.values(this.value)) {
      const cur = out[e.source]
      if (!cur || rank[e.state] > rank[cur]) out[e.source] = e.state
    }
    return out
  }
}
