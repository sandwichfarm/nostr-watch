// Live layer for the relays views: NIP-66 30166 events from the shared runtime, merged over snapshot rows.
// Events stay in the applesauce EventStore; only derived plain rows reach Svelte state.
import { onlyEvents } from 'applesauce-relay/operators'
import { mapEventsToStore } from 'applesauce-core'
import type { Runtime } from '../../runtime/store.ts'
import { KIND_DISCOVERY, patchesFrom30166 } from '../../sources/nip66.ts'
import { relayKey, type RelayPatch } from '../../sources/contract.ts'
import { watchNip66 } from '../../sources/nip66-watch.ts'
import { judgeReports, mergeReports, type RelayRow as SnapshotRelay } from '../../table/row.ts'
import type { Judge } from '../../sources/nip66.ts'

/** Keys whose change flashes a cell (the old trigger watched lastSeen; fields flash individually). */
export const WATCHED = ['state', 'rtt', 'nips', 'seenBy', 'lastSeen', 'software'] as const

/**
 * Apply a patch; return the merged row and the watched keys that actually changed. A patch with NIP-66 reports
 * merges them into the row's per-monitor reports, and state and seenBy are re-judged over all of them at `at`
 * (now, seconds) with `multiplier` (the visitor's freshness setting).
 */
export function mergePatch(
  row: SnapshotRelay,
  p: RelayPatch,
  at?: { multiplier: number; now: number },
): { row: SnapshotRelay; changed: string[] } {
  if (p.reports?.length && at) {
    const reports = mergeReports(row.reports, p.reports)
    p = { ...p, ...judgeReports(reports, at.multiplier, at.now), reports }
  }
  const next: SnapshotRelay = {
    ...row,
    ...(p.state ? { state: p.state } : {}),
    ...(p.rtt ? { rtt: p.rtt } : {}),
    ...(p.nips ? { nips: p.nips } : {}),
    ...(p.seenBy !== undefined ? { seenBy: p.seenBy } : {}),
    ...(p.lastSeen !== undefined ? { lastSeen: Math.max(p.lastSeen, row.lastSeen) } : {}),
    ...(p.software ? { software: { ...row.software, ...p.software } } : {}),
    ...(p.reports ? { reports: p.reports } : {}),
  }
  const changed = WATCHED.filter((k) => JSON.stringify(row[k]) !== JSON.stringify(next[k]))
  return { row: next, changed }
}

/** Index rows by normalised relay key. */
export const byKey = (rows: SnapshotRelay[]) => new Map(rows.map((r) => [relayKey(r.url), r]))

/**
 * Subscribe the shared pool to new 30166 reports and feed them through the shared store.
 * `onPatches` receives patches derived from the store timeline (never raw events in component state).
 * `authors` are the monitors to read (sources/monitors.ts › liveAuthors); empty reads every monitor.
 */
export function startLive(
  rt: Runtime,
  relays: string[],
  onPatches: (p: RelayPatch[]) => void,
  now: () => number = () => Math.floor(Date.now() / 1000),
  authors: readonly string[] = [],
  judge?: () => Judge,
): () => void {
  const subs: { unsubscribe(): void }[] = []
  const since = now()
  const filter = { kinds: [KIND_DISCOVERY], since, ...(authors.length ? { authors: [...authors] } : {}) }
  subs.push({ unsubscribe: watchNip66(rt.pool, relays) }) // source health for /sources/ and the status bar
  subs.push(
    rt.pool
      .subscription(relays, filter)
      .pipe(onlyEvents(), mapEventsToStore(rt.eventStore))
      .subscribe({ error: () => {} }),
  )
  subs.push(
    rt.eventStore.timeline(filter).subscribe((events) => {
      if (events.length) onPatches(patchesFrom30166(events, now(), judge?.()))
    }),
  )
  return () => subs.forEach((s) => s.unsubscribe())
}
