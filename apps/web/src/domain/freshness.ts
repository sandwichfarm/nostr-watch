// NIP-66 freshness, judged per monitor (progress/snapshot/findings.md §4). One rule for the build snapshot, the live
// runtime and the history derivation: a monitor's report is current while its age ≤ that monitor's announced
// `frequency` (kind 10166, seconds) × the freshness multiplier. Nothing here uses a global time range.
// Applies to NIP-66 data only: the API and CVM apply freshness server-side and are never re-judged with it.

/** The multiplier's bounds and default (config re-exports it as FRESHNESS_MULTIPLIER). */
export const MULTIPLIER = { min: 1, max: 2, step: 0.05, default: 1.1 } as const

/** Reports dated up to this far ahead (s) are treated as "now"; beyond it they're rejected as future-dated. */
export const SKEW_TOLERANCE_S = 300

/** The largest frequency we accept (30 days): anything above is not "a regular and predictable frequency". */
export const MAX_FREQUENCY_S = 30 * 86400

export type Verdict = 'current' | 'lapsed' | 'future'
export type RelayLiveness = 'online' | 'stale' | 'offline'

/** Clamp a multiplier to the allowed range, rounding to the 0.05 step; anything unusable gives the default. */
export function clampMultiplier(v: unknown, fallback: number = MULTIPLIER.default): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  if (!Number.isFinite(n)) return fallback
  const c = Math.min(MULTIPLIER.max, Math.max(MULTIPLIER.min, n))
  return Math.round(c / MULTIPLIER.step) * MULTIPLIER.step
}

/**
 * A 10166 `frequency` tag value → seconds, or null when the announcement has no usable frequency
 * (missing, non-integer, zero/negative, or absurdly large). A monitor without one cannot be judged.
 */
export function parseFrequency(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isInteger(raw) && raw > 0 && raw <= MAX_FREQUENCY_S ? raw : null
  if (typeof raw !== 'string' || !/^\d+$/.test(raw.trim())) return null
  return parseFrequency(Number(raw.trim()))
}

/** The window (s) a monitor's report stays current: frequency × multiplier, rounded down. */
export const windowOf = (frequency: number, multiplier: number): number => Math.floor(frequency * multiplier)

/** Age of a report at `now`, with small clock skew forgiven; null when it is future-dated beyond tolerance. */
export function ageOf(at: number, now: number): number | null {
  const age = now - at
  if (age >= 0) return age
  return -age <= SKEW_TOLERANCE_S ? 0 : null
}

/** One report against its own monitor's cadence. */
export function verdict(at: number, frequency: number, multiplier: number, now: number): Verdict {
  const age = ageOf(at, now)
  if (age === null) return 'future'
  return age <= windowOf(frequency, multiplier) ? 'current' : 'lapsed'
}

/** The time (s) until which a report keeps its relay current for that monitor. */
export const currentUntil = (at: number, frequency: number, multiplier: number): number =>
  at + windowOf(frequency, multiplier)

/**
 * A relay's state from its newest report per monitor:
 * - online: current for at least one monitor;
 * - stale: current for none, but some report missed its monitor's window by less than one more cycle;
 * - offline: otherwise.
 * Reports without a frequency or dated in the future are ignored (they're counted by the caller).
 */
export function relayLiveness(
  reports: readonly { at: number; frequency: number | null }[],
  multiplier: number,
  now: number,
): RelayLiveness {
  let stale = false
  for (const r of reports) {
    if (r.frequency === null) continue
    const age = ageOf(r.at, now)
    if (age === null) continue
    const w = windowOf(r.frequency, multiplier)
    if (age <= w) return 'online'
    if (age <= 2 * w) stale = true
  }
  return stale ? 'stale' : 'offline'
}
