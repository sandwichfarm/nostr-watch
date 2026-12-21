// The monitors pages' view logic (mockups js/core.js › monState, freqLabel, shortKey, ago and
// js/pages/monitor.js). Pure: no DOM, no snapshot loading, so the pages and the island share it.
import { num, type NumMode } from './format.ts'
import { MULTIPLIER, windowOf } from './freshness.ts'
import { rttAgrees, type Tally } from './agreement.ts'

export type MonitorStateKey = 'on' | 'behind' | 'overdue' | 'silent'
export interface MonitorState {
  key: MonitorStateKey
  label: string
  /** the `.state` class: online, stale, offline or dead */
  cls: 'online' | 'stale' | 'offline' | 'dead'
}

/**
 * A monitor's schedule state as of `now` (unix seconds), on the NIP-66 freshness rule (domain/freshness.ts): on
 * schedule while its last report is within its own frequency × the multiplier, behind for one more such window,
 * then overdue; "no reports seen" when no report of it was read at all. A monitor without a usable frequency can't
 * be judged on schedule (its reports are never current).
 */
export function monitorState(
  m: { lastReport: number | null; frequency: number | null },
  now: number,
  multiplier: number = MULTIPLIER.default,
): MonitorState {
  if (m.lastReport == null) return { key: 'silent', label: 'no reports seen', cls: 'dead' }
  const age = Math.max(0, now - m.lastReport) // a report from after `now` (clock skew, a live update) is fresh
  const w = m.frequency && m.frequency > 0 ? windowOf(m.frequency, multiplier) : 0
  if (w && age <= w) return { key: 'on', label: 'on schedule', cls: 'online' }
  if (w && age <= 2 * w) return { key: 'behind', label: 'behind', cls: 'stale' }
  return { key: 'overdue', label: 'overdue', cls: 'offline' }
}

/** Active: the monitor published a report within its own frequency × the multiplier (the only rule for it). */
export const isActiveMonitor = (
  m: { lastReport: number | null; frequency: number | null },
  now: number,
  multiplier: number = MULTIPLIER.default,
): boolean => monitorState(m, now, multiplier).key === 'on'

/** 14400 → "4h", 86400 → "1d", 300 → "5m". */
export const freqLabel = (s: number | null | undefined): string =>
  s == null || !Number.isFinite(s) || s <= 0
    ? '—'
    : s >= 86400
      ? `${+(s / 86400).toFixed(1)}d`
      : s >= 3600
        ? `${+(s / 3600).toFixed(1)}h`
        : `${Math.max(1, Math.round(s / 60))}m`

/** npub1abcdefg…wxyz: the first ten characters and the last four. */
export const shortKey = (npub: string): string => (npub ? `${npub.slice(0, 10)}…${npub.slice(-4)}` : '—')

/** A monitor's display name: its own, else its short npub (from its page path, /monitors/<npub>/). */
export function monitorTitle(m: { name: string | null; pubkey: string; path: string }): string {
  if (m.name) return m.name
  const key = /^\/monitors\/(npub1[02-9ac-hj-np-z]+)\/$/.exec(m.path)?.[1]
  return key ? shortKey(key) : `${m.pubkey.slice(0, 12)}…`
}

/** Whole-number formatting with thousands separators (mockups js/core.js › fmtN). */
export const fmtN = (n: number | null | undefined, mode: NumMode = 'en'): string =>
  n == null || !Number.isFinite(n) ? '—' : num(n, mode)

export interface MonitorRelay {
  url: string
  rtt: { open: number | null }
  geo: [number, number] | null
  observations: { monitor: string; open: number | null }[]
}

/**
 * How many relays a monitor reports: the build's own count for a monitor outside its set (`relaysReported`), else the
 * relays it was read reporting. Null is unknown, shown as —, never 0: a monitor whose reports were read has at least
 * one relay, and a snapshot from the API alone has last report times but no counts.
 */
export function relaysSeenBy(m: { relaysSeen: number; relaysReported?: number | null }): number | null {
  if (m.relaysReported !== undefined) return m.relaysReported
  return m.relaysSeen > 0 ? m.relaysSeen : null
}

export interface MonitorStats<R> {
  /** the snapshot's relays this monitor reported */
  seen: R[]
  /** its open RTT to each of them, where it measured one */
  opens: number[]
  median: number | null
  /**
   * [agreed, compared]: its relays where it and the network both have an open RTT, and how many of those are within
   * RTT_TOLERANCE of the network's (domain/agreement.ts). The open-RTT fallback for a snapshot without the build's
   * per-fact tallies; null when nothing could be compared. A missing RTT is never counted as agreement.
   */
  openTally: Tally | null
}

/**
 * What one monitor saw in the snapshot (mockups js/pages/monitor.js: seen, opens, med, agree). `reports` are the
 * [url, open RTT] pairs of a monitor outside the build's set, whose reports aren't among the relays' observations.
 */
export function monitorStats<R extends MonitorRelay>(
  relays: readonly R[],
  pubkey: string,
  reports: readonly (readonly [url: string, open: number | null])[] = [],
): MonitorStats<R> {
  const reported = new Map(reports.map(([url, open]) => [url, { open }]))
  const own = (r: R) => r.observations.find((o) => o.monitor === pubkey) ?? reported.get(r.url)
  const seen = relays.filter((r) => own(r) !== undefined)
  const opens = seen
    .map((r) => own(r)?.open)
    .filter((v): v is number => typeof v === 'number' && v > 0)
    .sort((a, b) => a - b)
  const median = opens.length ? opens[Math.floor(opens.length / 2)]! : null
  let agreed = 0
  let compared = 0
  for (const r of seen) {
    const p = own(r)?.open
    const net = r.rtt.open
    if (!p || !net) continue
    compared++
    if (rttAgrees(p, [net])) agreed++
  }
  return { seen, opens, median, openTally: compared ? [agreed, compared] : null }
}

/**
 * The schedule board's 24 expected reports, oldest first (mockups js/pages/monitor.js › cells). The snapshot
 * keeps only a monitor's last report, so only the newest expected report can be judged: on time ('') or late
 * while the monitor is on schedule or behind, missed when it is overdue or silent. Every earlier slot is
 * unknown ('unk'), and the last cell is the next expected report ('now').
 */
export type SchedCell = '' | 'late' | 'miss' | 'unk' | 'now'
export function scheduleCells(state: MonitorStateKey, n = 24): SchedCell[] {
  const last: SchedCell = state === 'on' ? '' : state === 'behind' ? 'late' : 'miss'
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? 'now' : i === n - 2 ? last : 'unk'))
}

export const SCHED_TITLE: Record<SchedCell, string> = {
  '': 'on time',
  late: 'late',
  miss: 'missed',
  unk: 'no data yet',
  now: 'next',
}
