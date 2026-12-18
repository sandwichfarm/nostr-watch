import { RelayDiscovery, RelayMonitor } from 'applesauce-common/casts'
import type { NostrEvent, Filter } from 'applesauce-core/helpers'
import { relayKey, type DataSource, type MonitorInfo, type RelayPatch } from './contract.ts'
import { CAPABILITIES } from './matrix.ts'
import { MULTIPLIER } from '../domain/freshness.ts'
import { judgeReports, type Report } from '../table/row.ts'

export const KIND_DISCOVERY = 30166
export const KIND_MONITOR = 10166

/** What the adapter needs from the runtime: a way to request events (pool → store). */
export type Nip66Io = {
  /** Fetch events matching `filters` from the NIP-66 relays and resolve when EOSE/timeout. */
  request(filters: Filter[], signal?: AbortSignal): Promise<NostrEvent[]>
  /** Monitors to read from (the selection in monitors.ts); empty means all. */
  monitors(): string[]
  /** Window for "recent" discovery events, in seconds. */
  windowSec: number
  /** Per-monitor freshness (frequencies and the visitor's multiplier); without it patches carry no state. */
  judge?: () => Judge
  now?: () => number
}

const median = (xs: number[]): number | null => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.floor((s.length - 1) / 2)]!
}

/** How the browser judges NIP-66 freshness: each monitor's announced frequency, and the visitor's multiplier. */
export type Judge = { freqs: ReadonlyMap<string, number>; multiplier: number }

/**
 * Newest 30166 per (relay, monitor) → one relay patch, using the applesauce casts for parsing. State and seenBy are
 * judged per monitor (domain/freshness.ts): a report counts only when its monitor's 10166 frequency is known, from
 * `judge.freqs` (keyed by the monitor key's first 8 hex) or a 10166 in `events`. With no judgeable report the patch
 * carries no state, never a guess from a fixed window.
 */
export function patchesFrom30166(events: NostrEvent[], now: number, judge?: Judge): RelayPatch[] {
  const freqs = new Map(judge?.freqs ?? [])
  for (const m of monitorsFrom10166(events)) if (m.frequency) freqs.set(m.pubkey.slice(0, 8), m.frequency)
  const multiplier = judge?.multiplier ?? MULTIPLIER.default
  const newest = new Map<string, NostrEvent>()
  for (const e of events) {
    if (e.kind !== KIND_DISCOVERY) continue
    const d = e.tags.find((t) => t[0] === 'd')?.[1]
    if (!d) continue
    const k = `${relayKey(d)}|${e.pubkey}`
    const prev = newest.get(k)
    if (!prev || e.created_at > prev.created_at) newest.set(k, e)
  }
  const byRelay = new Map<string, NostrEvent[]>()
  for (const [k, e] of newest) {
    const url = k.split('|')[0]!
    byRelay.set(url, [...(byRelay.get(url) ?? []), e])
  }
  const out: RelayPatch[] = []
  for (const [url, evs] of byRelay) {
    const casts = evs.map((e) => new RelayDiscovery(e, undefined as never))
    const pick = (f: (c: RelayDiscovery) => number | undefined) =>
      median(casts.map(f).filter((v): v is number => typeof v === 'number'))
    const lastSeen = Math.max(...evs.map((e) => e.created_at))
    const latest = casts[evs.findIndex((e) => e.created_at === lastSeen)]!
    const reports = evs.flatMap((e): Report[] => {
      const f = freqs.get(e.pubkey.slice(0, 8))
      return f ? [[f, e.created_at, e.pubkey.slice(0, 8)]] : []
    })
    const judged = reports.length ? judgeReports(reports, multiplier, now) : null
    const reqs = latest.requirements
    out.push({
      url,
      network: latest.networkType ?? undefined,
      nips: [...new Set(casts.flatMap((c) => c.supportedNIPs.map(Number)))]
        .filter(Number.isInteger)
        .sort((a, b) => a - b),
      rtt: { open: pick((c) => c.rttOpen), read: pick((c) => c.rttRead), write: pick((c) => c.rttWrite) },
      lastSeen,
      ...(judged ? { seenBy: judged.seenBy, state: judged.state, reports } : {}),
      requirements: {
        auth: reqs.includes('auth'),
        payment: reqs.includes('payment'),
        pow: reqs.includes('pow'),
        writes: !reqs.includes('!writes'),
      },
    })
  }
  return out.sort((a, b) => (a.url < b.url ? -1 : 1))
}

export function monitorsFrom10166(events: NostrEvent[]): MonitorInfo[] {
  const newest = new Map<string, NostrEvent>()
  for (const e of events)
    if (e.kind === KIND_MONITOR && (newest.get(e.pubkey)?.created_at ?? -1) < e.created_at)
      newest.set(e.pubkey, e)
  return [...newest.values()]
    .map((e) => {
      const m = new RelayMonitor(e, undefined as never)
      return {
        pubkey: e.pubkey,
        frequency: m.frequency ?? null,
        lastSeen: e.created_at,
        checks: m.checks ?? [],
        geo: null,
      }
    })
    .sort((a, b) => (a.pubkey < b.pubkey ? -1 : 1))
}

export function nip66Source(io: Nip66Io): DataSource {
  const now = () => io.now?.() ?? Math.floor(Date.now() / 1000)
  const filter = (extra: Filter = {}): Filter[] => {
    const authors = io.monitors()
    return [
      {
        kinds: [KIND_DISCOVERY],
        since: now() - io.windowSec,
        ...(authors.length ? { authors } : {}),
        ...extra,
      },
    ]
  }
  return {
    id: 'nip66',
    capabilities: new Set(CAPABILITIES.nip66),
    listRelays: async (signal) => patchesFrom30166(await io.request(filter(), signal), now(), io.judge?.()),
    relayState: async (url, signal) => {
      const key = relayKey(url)
      const variants = [...new Set([key, key.replace(/\/$/, ''), url])]
      return (
        patchesFrom30166(await io.request(filter({ '#d': variants }), signal), now(), io.judge?.())[0] ?? null
      )
    },
    listMonitors: async (signal) => monitorsFrom10166(await io.request([{ kinds: [KIND_MONITOR] }], signal)),
  }
}
