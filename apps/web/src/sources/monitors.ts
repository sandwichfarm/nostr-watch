import type { MonitorInfo } from './contract.ts'
import { MULTIPLIER, verdict } from '../domain/freshness.ts'

export type MonitorPolicy = { defaults: string[]; minActive: number; fallback: 'rank' | 'none' }
export type MonitorSelection = {
  selected: string[]
  /** `defaults` = the build's monitors are healthy; `degraded` = topped up by rank; `fallback` = no default was active. */
  mode: 'defaults' | 'degraded' | 'fallback' | 'empty'
  inactiveDefaults: string[]
}

const HEX = /^[0-9a-f]{64}$/

/**
 * The monitors whose reports a live NIP-66 query reads: the visitor's choice (preference
 * `monitors.selected`, set on /monitors/) when they made one, else the build's defaults. Empty means
 * every author (no defaults configured). Only lower-case 64-hex keys pass, at most 64.
 */
export function liveAuthors(
  user: unknown,
  defaults: readonly string[],
  fill: MonitorFill | null = null,
  minActive: unknown = 0,
): string[] {
  const valid = (xs: readonly unknown[]) =>
    [...new Set(xs.filter((x): x is string => typeof x === 'string' && HEX.test(x)))].slice(0, 64)
  const chosen = Array.isArray(user) ? valid(user) : []
  if (chosen.length) return chosen
  // automatic: the build's defaults, topped up with the best other active monitors while fewer than
  // `monitors.minActive` defaults were active at the snapshot (mockups prefs › monitors: "fills gaps gracefully")
  const min =
    typeof minActive === 'number' && Number.isFinite(minActive) ? Math.min(20, Math.max(0, minActive)) : 0
  const need = fill ? Math.max(0, min - fill.active) : 0
  return valid([...defaults, ...(fill?.ranked.slice(0, need) ?? [])])
}

/** What automatic selection can top up from: how many defaults were active, and the other active monitors, best first. */
export type MonitorFill = { active: number; ranked: string[] }
type SnapMonitor = { pubkey: string; frequency: number | null; lastReport: number | null }

/** Built from the snapshot (`now` = its time) and written to `data-monitor-fill` as `active:pk,pk,…`. */
export function monitorFill(
  monitors: readonly SnapMonitor[],
  defaults: readonly string[],
  now: number,
  max = 20,
  multiplier: number = MULTIPLIER.default,
): string {
  const info = monitors.map((m) => ({
    pubkey: m.pubkey,
    frequency: m.frequency,
    lastSeen: m.lastReport,
    checks: [],
    geo: null,
  }))
  const active = info.filter((m) => isActive(m, now, multiplier))
  const def = new Set(defaults)
  const n = active.filter((m) => def.has(m.pubkey)).length
  const ranked = active
    .filter((m) => !def.has(m.pubkey))
    .sort(rank)
    .slice(0, max)
  return `${n}:${ranked.map((m) => m.pubkey).join(',')}`
}

/** Reads `data-monitor-fill` back; anything malformed is no top-up. */
export function parseFill(raw: unknown): MonitorFill | null {
  if (typeof raw !== 'string') return null
  const m = /^(\d{1,3}):([0-9a-z,]{0,1400})$/.exec(raw)
  if (!m) return null
  return { active: Number(m[1]), ranked: m[2]!.split(',').filter((x) => HEX.test(x)) }
}

/**
 * A monitor is active when it reported within its own announced frequency × the NIP-66 freshness multiplier
 * (domain/freshness.ts; the same rule as monitor-view › monitorState). Without a frequency it can't be judged.
 */
export function isActive(m: MonitorInfo, now: number, multiplier: number = MULTIPLIER.default): boolean {
  if (m.lastSeen === null || !m.frequency || m.frequency <= 0) return false
  return verdict(m.lastSeen, m.frequency, multiplier, now) !== 'lapsed'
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
  multiplier: number = MULTIPLIER.default,
): MonitorSelection {
  const wanted = user && user.length ? user : policy.defaults
  const byKey = new Map(monitors.map((m) => [m.pubkey, m]))
  const activeDefaults = wanted.filter((pk) => {
    const m = byKey.get(pk)
    return m ? isActive(m, now, multiplier) : false
  })
  const inactiveDefaults = wanted.filter((pk) => !activeDefaults.includes(pk))
  if (activeDefaults.length >= policy.minActive && activeDefaults.length > 0)
    return { selected: activeDefaults, mode: 'defaults', inactiveDefaults }
  if (policy.fallback === 'none')
    return { selected: activeDefaults, mode: activeDefaults.length ? 'degraded' : 'empty', inactiveDefaults }
  const others = monitors
    .filter((m) => !activeDefaults.includes(m.pubkey) && isActive(m, now, multiplier))
    .sort(rank)
  const need = Math.max(policy.minActive, 1) - activeDefaults.length
  const selected = [...activeDefaults, ...others.slice(0, need).map((m) => m.pubkey)]
  if (!selected.length) return { selected, mode: 'empty', inactiveDefaults }
  return { selected, mode: activeDefaults.length ? 'degraded' : 'fallback', inactiveDefaults }
}

/**
 * The announced monitors' frequencies (kind 10166, seconds) for the browser's freshness judgement, written to
 * `data-monitor-freqs` as `pk8:seconds,…` (a monitor key's first 8 hex). Monitors without a valid frequency are left
 * out: their reports are never judged (domain/freshness.ts).
 */
export const monitorFreqs = (monitors: readonly { pubkey: string; frequency: number | null }[]): string =>
  monitors
    .filter((m) => HEX.test(m.pubkey) && Number.isInteger(m.frequency) && m.frequency! > 0)
    .map((m) => `${m.pubkey.slice(0, 8)}:${m.frequency}`)
    .join(',')

/** Reads `data-monitor-freqs` back; malformed entries are dropped. */
export function parseFreqs(raw: unknown): Map<string, number> {
  const out = new Map<string, number>()
  if (typeof raw !== 'string') return out
  for (const part of raw.split(',').slice(0, 500)) {
    const m = /^([0-9a-f]{8}):(\d{1,7})$/.exec(part)
    if (m && Number(m[2]) > 0 && Number(m[2]) <= 30 * 86400) out.set(m[1]!, Number(m[2]))
  }
  return out
}
