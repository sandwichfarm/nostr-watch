// Live layer for the relays views: NIP-66 30166 events from the shared runtime, merged over snapshot rows.
// Events stay in the applesauce EventStore; only derived plain rows reach Svelte state.
import { verifyEvent, type NostrEvent } from 'applesauce-core/helpers'
import type { Runtime } from '../../runtime/store.ts'
import { KIND_DISCOVERY, patchesFrom30166 } from '../../sources/nip66.ts'
import { relayKey, type RelayPatch } from '../../sources/contract.ts'
import { watchNip66 } from '../../sources/nip66-watch.ts'
import { judgeReports, mergeReports, type RelayRow as SnapshotRelay } from '../../table/row.ts'
import type { Judge } from '../../sources/nip66.ts'

/** Keys whose change flashes a cell (the old trigger watched lastSeen; fields flash individually). */
export const WATCHED = [
  'state',
  'rtt',
  'nips',
  'seenBy',
  'lastSeen',
  'software',
  'requirements',
  'network',
  'cc',
] as const

export function changedFields(row: SnapshotRelay, next: SnapshotRelay) {
  return WATCHED.filter((k) => row[k] !== next[k] && JSON.stringify(row[k]) !== JSON.stringify(next[k]))
}

/** A paused table needs at most one patch per known relay, even across a
 * full directory refresh. Keep each monitor's newest observation. */
export function queuedPatch(prev: RelayPatch | undefined, incoming: RelayPatch): RelayPatch {
  if (!prev) return incoming
  const older = incoming.lastSeen !== undefined && incoming.lastSeen < (prev.lastSeen ?? 0)
  const next = older ? prev : { ...prev, ...incoming }
  if (incoming.reports?.length && prev.reports?.length)
    return { ...next, reports: mergeReports(prev.reports, incoming.reports) }
  return next
}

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
  // The stream can overtake a paginated catch-up. An older observation can
  // fill a gap in the monitor history, but must not roll back live measurements.
  if (p.lastSeen !== undefined && p.lastSeen < row.lastSeen) {
    if (!p.reports?.length || !row.reports?.length) return { row, changed: [] }
    p = { url: p.url, reports: p.reports }
  }
  if (p.reports?.length && at) {
    const reports = mergeReports(row.reports, p.reports)
    p = { ...p, ...judgeReports(reports, at.multiplier, at.now), reports }
  }
  const next: SnapshotRelay = {
    ...row,
    ...(p.network ? { network: p.network } : {}),
    ...(p.requirements ? { requirements: p.requirements } : {}),
    ...(p.cc ? { cc: p.cc } : {}),
    ...(p.state ? { state: p.state } : {}),
    ...(p.rtt ? { rtt: p.rtt } : {}),
    ...(p.nips ? { nips: p.nips } : {}),
    ...(p.seenBy !== undefined ? { seenBy: p.seenBy } : {}),
    ...(p.lastSeen !== undefined ? { lastSeen: Math.max(p.lastSeen, row.lastSeen) } : {}),
    ...(p.software ? { software: { ...row.software, ...p.software } } : {}),
    ...(p.reports ? { reports: p.reports } : {}),
  }
  const changed = changedFields(row, next)
  return { row: next, changed }
}

/** Index rows by normalised relay key. */
export const byKey = (rows: SnapshotRelay[]) => new Map(rows.map((r) => [relayKey(r.url), r]))

/**
 * Subscribe the shared pool to new 30166 reports. Each verified report is stored in the shared store (best effort)
 * and, batched over `batchMs`, turned into patches for `onPatches` (never raw events in component state).
 * `authors` are the monitors to read (sources/monitors.ts › liveAuthors); empty reads every monitor.
 *
 * The patches come from the subscription itself, not from a store timeline: with the OPFS store every timeline
 * read is a round trip to the storage worker, which the snapshot backfill keeps busy, and a timed-out read ended
 * the timeline for good, so no live report reached the rows.
 */
export function startLive(
  rt: Runtime,
  relays: string[],
  onPatches: (p: RelayPatch[]) => void,
  now: () => number = () => Math.floor(Date.now() / 1000),
  authors: readonly string[] = [],
  judge?: () => Judge,
  batchMs = 100,
): () => void {
  const subs: { unsubscribe(): void }[] = []
  const since = now()
  const filter = { kinds: [KIND_DISCOVERY], since, ...(authors.length ? { authors: [...authors] } : {}) }
  const only = authors.length ? new Set(authors) : null
  const seen = new Set<string>()
  let batch: NostrEvent[] = []
  let timer: ReturnType<typeof setTimeout> | undefined
  const flush = () => {
    timer = undefined
    const events = batch
    batch = []
    if (events.length) onPatches(patchesFrom30166(events, now(), judge?.()))
  }
  subs.push({ unsubscribe: watchNip66(rt.pool, relays) }) // source health for /sources/ and the status bar
  subs.push(
    rt.pool.subscription(relays, filter).subscribe({
      next: (e: NostrEvent | string) => {
        // the stream also carries "EOSE"; the relays filter by author, a stray report is dropped here as well
        if (typeof e !== 'object' || e.kind !== KIND_DISCOVERY || seen.has(e.id)) return
        if ((only && !only.has(e.pubkey)) || !verifyEvent(e)) return
        seen.add(e.id)
        void Promise.resolve()
          .then(() => rt.eventStore.add(e))
          .catch(() => {})
        batch.push(e)
        timer ??= setTimeout(flush, batchMs)
      },
      error: () => {},
    }),
  )
  return () => {
    subs.forEach((s) => s.unsubscribe())
    clearTimeout(timer)
  }
}
