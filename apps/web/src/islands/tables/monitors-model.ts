// The monitors table's view model (pure, no DOM): the one-time order, which rows "hide inactive" keeps, the relay
// count a row shows, and the queue that holds newly found monitors back while the visitor is using the table.
// Rows must never move under the pointer or the keyboard focus, so nothing here re-sorts on live data: the order is
// taken once (mount, a header click, the hide toggle) and live results only restyle rows in place.
import type { MonitorRow } from '../../table/others.ts'
import type { MonitorStateKey } from '../../domain/monitor-view.ts'

/** Activity, best first: on schedule, behind, overdue, no reports seen. */
const ACTIVITY: Record<MonitorStateKey, number> = { on: 0, behind: 1, overdue: 2, silent: 3 }

/**
 * A row's relay count: for a monitor the build read, the relays it reported in the snapshot; for any other, how many
 * relays it currently reports (counted at build, or live after a click). Null is unknown, shown as `?`, never 0;
 * so is a default monitor the build read nothing from.
 */
export function relayCount(r: MonitorRow, inBuild: boolean, live?: number | null): number | null {
  if (live != null) return live
  // a default with no report read at all (a fixture, a last-good or API snapshot) is unknown, not 0
  if (inBuild && (r.relaysSeen > 0 || r.lastReport != null)) return r.relaysSeen
  return r.relaysReported ?? null
}

/**
 * The time (unix s) a monitor's activity is judged at: `now` once the relays answered with a report of it, else the
 * snapshot's time, so its snapshot judgement stands. Judging a snapshot report at now would turn every monitor of an
 * old build overdue as soon as any other monitor answered (a slow or partial answer, a monitor the relays don't carry).
 */
export const judgeTime = (liveReport: number | null | undefined, snapshotAt: number, now: number): number =>
  liveReport != null ? now : snapshotAt

/**
 * The one-time order: monitors in use first, then by activity, then the newest report, then the most relays, then by name. Taken once;
 * the caller keeps the result and never re-runs it on live updates.
 */
export function initialOrder(
  rows: readonly MonitorRow[],
  used: (r: MonitorRow) => boolean,
  activity: (r: MonitorRow) => MonitorStateKey,
  count: (r: MonitorRow) => number | null,
): MonitorRow[] {
  const key = new Map(
    rows.map((r) => [r.pubkey, [used(r) ? 0 : 1, ACTIVITY[activity(r)], r.lastReport ?? 0, count(r) ?? -1]]),
  )
  const name = (r: MonitorRow) => (r.name ?? r.pubkey).toLowerCase()
  return [...rows].sort((a, b) => {
    const [ua, aa, ta, ca] = key.get(a.pubkey)!
    const [ub, ab, tb, cb] = key.get(b.pubkey)!
    return (
      ua! - ub! || aa! - ab! || tb! - ta! || cb! - ca! || (name(a) < name(b) ? -1 : name(a) > name(b) ? 1 : 0)
    )
  })
}

/** Which rows "hide inactive" keeps: the active ones, and every monitor in use (so it can be unticked). */
export function keptRows(
  rows: readonly MonitorRow[],
  hide: boolean,
  active: (r: MonitorRow) => boolean,
  used: (r: MonitorRow) => boolean,
): Set<string> {
  return new Set(rows.filter((r) => !hide || active(r) || used(r)).map((r) => r.pubkey))
}

/**
 * Newly found monitors (announced live, or found active after the page loaded) wait here while the visitor is
 * using the table (pointer over it or focus in it), then are appended below every row already shown, so no row
 * above them moves. `flush` returns what to append, in arrival order.
 */
export function insertionQueue(interacting: () => boolean) {
  const pending: string[] = []
  return {
    /** queue a monitor; returns true if it can be appended now */
    add(pubkey: string): boolean {
      if (!pending.includes(pubkey)) pending.push(pubkey)
      return !interacting()
    },
    /** the queued monitors to append now (none while the visitor is using the table) */
    flush(): string[] {
      if (interacting() || !pending.length) return []
      return pending.splice(0, pending.length)
    },
    size: () => pending.length,
  }
}

/**
 * The title of a count taken from an inactive monitor's last reports (not current): "relays in its last reports
 * (3 days old)". `newest` is its newest report (unix s), `now` in unix s; unknown age says so.
 */
export function staleTitle(newest: number | null, now: number): string {
  if (!newest) return 'relays in its last reports (not current)'
  const s = Math.max(0, now - newest)
  const [n, unit] =
    s >= 86400 ? [Math.round(s / 86400), 'day'] : s >= 3600 ? [Math.round(s / 3600), 'hour'] : [0, '']
  const age = n ? `${n} ${unit}${n === 1 ? '' : 's'} old` : 'under an hour old'
  return `relays in its last reports (${age}, not current)`
}
