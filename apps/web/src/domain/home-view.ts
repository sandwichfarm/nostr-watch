// The home page's view logic (mockups js/pages/home.js). Pure: no DOM, no snapshot loading, so the page and its
// live module share it and it is unit-tested.
import { monitorState } from './monitor-view.ts'

// The snapshot fields this module reads (structural: domain/ doesn't import the snapshot pipeline).
type RelayState = 'online' | 'stale' | 'offline'
interface HomeRelay {
  url: string
  host: string
  state: RelayState
  cc: string | null
  lastSeen: number
  observations: readonly { monitor: string; open: number | null; at: number }[]
}
interface HomeMonitor {
  pubkey: string
  name: string | null
  nostrwatch: boolean
  frequency: number | null
  lastReport: number | null
}
interface Snapshot {
  meta: { snapshotAt: number }
  relays: readonly HomeRelay[]
  monitors: readonly HomeMonitor[]
}

/** 1797503944 → "10:39:04": the mockup's clock (core.js › clock), UTC so the build and the browser agree. */
export const clock = (t: number): string => new Date(t * 1000).toISOString().slice(11, 19)

/** The mockup's relative age (core.js › ago), in seconds. */
export function agoS(sec: number | null | undefined): string {
  if (sec == null || !Number.isFinite(sec)) return '—'
  const s = Math.max(0, Math.round(sec))
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.round(s / 60)}m ago`
  if (s < 86400) return `${Math.round(s / 3600)}h ago`
  return `${Math.round(s / 86400)}d ago`
}

/** A relay's display host: the URL without its scheme and trailing slash (the snapshot's `host`). */
export const hostOf = (url: string): string => url.replace(/^wss?:\/\//i, '').replace(/\/+$/, '')

/** One row of the live strip: a monitor's report on a relay. */
export interface FeedEntry {
  at: number
  url: string
  host: string
  state: RelayState
  open: number | null
  /** the reporting monitor first, then the relay's other named monitors: at most two names */
  seenBy: string[]
}

/** The names a "seen by" cell lists: the reporting monitor's first, then others that report the relay. */
export function seenBy(
  reporter: string,
  others: readonly string[],
  names: ReadonlyMap<string, string>,
): string[] {
  const out: string[] = []
  for (const pk of [reporter, ...others]) {
    const n = names.get(pk)
    if (n && !out.includes(n)) out.push(n)
    if (out.length === 2) break
  }
  return out
}

/** The monitors' names by pubkey (unnamed monitors are left out, as the mockup filters them). */
export const monitorNames = (snap: Pick<Snapshot, 'monitors'>): Map<string, string> =>
  new Map(snap.monitors.flatMap((m) => (m.name ? [[m.pubkey, m.name] as [string, string]] : [])))

/**
 * The live strip's settled state: the snapshot's newest reports, one per relay, newest first (mockups home.js
 * seeds the strip with the most recently seen relays). Each is a real report: its monitor, time and open RTT.
 */
export function recentReports(snap: Pick<Snapshot, 'relays' | 'monitors'>, n = 6): FeedEntry[] {
  const names = monitorNames(snap)
  return snap.relays
    .flatMap((r) => {
      const last = [...r.observations].sort((a, b) => b.at - a.at)[0]
      if (!last) return []
      const others = r.observations.filter((o) => o.monitor !== last.monitor).map((o) => o.monitor)
      return [
        {
          at: last.at,
          url: r.url,
          host: r.host,
          state: r.state,
          open: last.open,
          seenBy: seenBy(last.monitor, others, names),
        },
      ]
    })
    .sort((a, b) => b.at - a.at || (a.host < b.host ? -1 : 1))
    .slice(0, n)
}

/** The movers panel's offline rows (mockups home.js › offl): the first four offline relays and their age. */
export function offlineRelays(snap: Pick<Snapshot, 'relays' | 'meta'>, n = 4) {
  return snap.relays
    .filter((r) => r.state === 'offline')
    .slice(0, n)
    .map((r) => ({ url: r.url, host: r.host, ago: agoS(snap.meta.snapshotAt - r.lastSeen) }))
}

/** The home vitals' counts: countries reported, and the nostr.watch monitors among those announced. */
export function homeCounts(snap: Pick<Snapshot, 'relays' | 'monitors'>) {
  return {
    countries: new Set(snap.relays.map((r) => r.cc?.toLowerCase()).filter(Boolean)).size,
    nostrwatch: snap.monitors.filter((m) => m.nostrwatch).length,
    announced: snap.monitors.length,
  }
}

/** The nostr.watch monitors' schedule, judged as of `at` (the snapshot): on schedule, behind, overdue. */
export function scheduleCounts(snap: Pick<Snapshot, 'monitors'>, at: number) {
  const out = { on: 0, behind: 0, overdue: 0 }
  for (const m of snap.monitors) {
    if (!m.nostrwatch) continue
    const k = monitorState(m, at).key
    if (k === 'on') out.on++
    else if (k === 'behind') out.behind++
    else out.overdue++
  }
  return out
}
