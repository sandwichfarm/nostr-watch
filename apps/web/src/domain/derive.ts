import type { CheckKind, Liveness, Observation, Relay } from './types'

/** Liveness from the newest observation's age: online ≤ 2 h, stale ≤ 24 h, else offline. */
export const ONLINE_MS = 2 * 3600_000
export const STALE_MS = 24 * 3600_000

export function liveness(lastSeen: number | null, now: number): Liveness {
  if (lastSeen === null) return 'unknown'
  const age = now - lastSeen
  if (age <= ONLINE_MS) return 'online'
  if (age <= STALE_MS) return 'stale'
  return 'offline'
}

export function median(values: number[]): number | undefined {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b)
  if (v.length === 0) return undefined
  const mid = v.length >> 1
  return v.length % 2 ? v[mid] : Math.floor((v[mid - 1]! + v[mid]!) / 2)
}

/** Median RTT per check across the newest observation from each monitor. */
export function rttSummary(obs: Observation[]): Partial<Record<CheckKind, number>> {
  const out: Partial<Record<CheckKind, number>> = {}
  for (const k of ['open', 'read', 'write'] as const) {
    const m = median(obs.map((o) => o.rtt[k]).filter((x): x is number => typeof x === 'number'))
    if (m !== undefined) out[k] = m
  }
  return out
}

/** Newest observation per monitor. */
export function latestByMonitor(obs: Observation[]): Observation[] {
  const by = new Map<string, Observation>()
  for (const o of obs) {
    const cur = by.get(o.monitor)
    if (!cur || o.at > cur.at) by.set(o.monitor, o)
  }
  return [...by.values()]
}

/**
 * How close one monitor's open RTT is to the consensus: 1 at the median, falling off
 * with the median absolute deviation (scaled by `mad`). Undefined if no data.
 */
export function agreement(value: number | undefined, all: number[], mad = 3): number | undefined {
  if (value === undefined) return undefined
  const m = median(all)
  if (m === undefined) return undefined
  const dev = median(all.map((x) => Math.abs(x - m))) ?? 0
  const scale = Math.max(dev * mad, 1)
  return Math.max(0, 1 - Math.abs(value - m) / scale)
}

/** Share of `buckets` time slots in [from, to) that have at least one observation. */
export function uptime(times: number[], from: number, to: number, buckets: number): number | undefined {
  if (buckets <= 0 || to <= from) return undefined
  const size = (to - from) / buckets
  const hit = new Set<number>()
  for (const t of times) if (t >= from && t < to) hit.add(Math.floor((t - from) / size))
  return hit.size / buckets
}

function mostCommon<T>(values: (T | undefined)[]): T | undefined {
  const counts = new Map<T, number>()
  for (const v of values) if (v !== undefined) counts.set(v, (counts.get(v) ?? 0) + 1)
  let best: T | undefined
  let n = 0
  for (const [v, c] of counts) if (c > n) [best, n] = [v, c]
  return best
}

/** One relay's row from all of its observations. */
export function aggregateRelay(url: string, obs: Observation[], monitorsTotal: number, now: number): Relay {
  const latest = latestByMonitor(obs)
  const lastSeen = obs.length ? Math.max(...obs.map((o) => o.at)) : null
  const host = url.replace(/^wss?:\/\//, '').split('/')[0]!
  return {
    url,
    host,
    network: mostCommon(latest.map((o) => o.network)) ?? 'clearnet',
    liveness: liveness(lastSeen, now),
    lastSeen,
    monitorsSeen: latest.length,
    monitorsTotal,
    rtt: rttSummary(latest),
    nips: [...new Set(latest.flatMap((o) => o.nips ?? []))].sort((a, b) => a - b),
    software: mostCommon(latest.map((o) => o.software)),
    version: mostCommon(latest.map((o) => o.version)),
    countryCode: mostCommon(latest.map((o) => o.countryCode)),
    geohash: mostCommon(latest.map((o) => o.geohash)),
    operator: mostCommon(latest.map((o) => o.operator)),
    requirements: [...new Set(latest.flatMap((o) => o.requirements ?? []))].sort(),
  }
}
