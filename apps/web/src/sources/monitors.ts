import type { MonitorInfo } from './contract.ts'

export type MonitorPolicy = { defaults: string[]; minActive: number; fallback: 'rank' | 'none' }
export type MonitorSelection = {
  selected: string[]
  /** `defaults` = the build's monitors are healthy; `degraded` = topped up by rank; `fallback` = no default was active. */
  mode: 'defaults' | 'degraded' | 'fallback' | 'empty'
  inactiveDefaults: string[]
}

/** A monitor is active when it reported within `graceFactor` × its own announced frequency. */
export function isActive(m: MonitorInfo, now: number, graceFactor = 3): boolean {
  if (m.lastSeen === null) return false
  const freq = m.frequency ?? 3600
  return now - m.lastSeen <= freq * graceFactor
}

/** Rank: most recent report first, then shortest frequency, then pubkey for determinism. */
const rank = (a: MonitorInfo, b: MonitorInfo) =>
  (b.lastSeen ?? 0) - (a.lastSeen ?? 0) ||
  (a.frequency ?? Infinity) - (b.frequency ?? Infinity) ||
  (a.pubkey < b.pubkey ? -1 : 1)

/**
 * I6: build defaults first; if fewer than `minActive` of them are active, top up with the
 * best-ranked other active monitors (graceful degradation); with no active default at all and
 * `fallback: 'rank'`, use the ranking alone.
 */
export function selectMonitors(
  policy: MonitorPolicy,
  monitors: MonitorInfo[],
  now: number,
  user?: string[],
): MonitorSelection {
  const wanted = user && user.length ? user : policy.defaults
  const byKey = new Map(monitors.map((m) => [m.pubkey, m]))
  const activeDefaults = wanted.filter((pk) => {
    const m = byKey.get(pk)
    return m ? isActive(m, now) : false
  })
  const inactiveDefaults = wanted.filter((pk) => !activeDefaults.includes(pk))
  if (activeDefaults.length >= policy.minActive && activeDefaults.length > 0)
    return { selected: activeDefaults, mode: 'defaults', inactiveDefaults }
  if (policy.fallback === 'none')
    return { selected: activeDefaults, mode: activeDefaults.length ? 'degraded' : 'empty', inactiveDefaults }
  const others = monitors.filter((m) => !activeDefaults.includes(m.pubkey) && isActive(m, now)).sort(rank)
  const need = Math.max(policy.minActive, 1) - activeDefaults.length
  const selected = [...activeDefaults, ...others.slice(0, need).map((m) => m.pubkey)]
  if (!selected.length) return { selected, mode: 'empty', inactiveDefaults }
  return { selected, mode: activeDefaults.length ? 'degraded' : 'fallback', inactiveDefaults }
}
