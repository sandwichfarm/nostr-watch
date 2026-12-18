// Snapshot rows → the interactive map's points (model.ts › MapPoint, MapView.svelte › Mark): relays in their
// own colour and state with a ring when a live report arrived this visit; monitors as squares, judged by their
// schedule, with a ring while active.
import { isGeo, project, type MapPoint } from './model.ts'
import type { Mark } from './MapView.svelte'
import { ago } from '../../domain/format.ts'
import { relayPath } from '../../domain/relay-path.ts'
import { relayKey } from '../../sources/contract.ts'
import { freqLabel, monitorState, monitorTitle, type MonitorState } from '../../domain/monitor-view.ts'

export type RelayLike = {
  url: string
  host: string
  geo?: [number, number] | null
  state: string
  seenBy: number
  lastSeen: number
  rtt: { open: number | null }
  country?: string | null
  cc?: string | null
}

export type MonitorLike = {
  pubkey: string
  name: string | null
  path: string
  frequency: number | null
  relaysSeen: number
  lastReport: number | null
  nostrwatch?: boolean
  geo?: [number, number] | null
}

/**
 * Relays with a location. `seen` holds the relay keys a live report arrived for this visit; `color` gives a
 * relay's own colour (null: the state colours); `now` is ms for the "last seen" line.
 */
export function relayPoints(
  rows: readonly RelayLike[],
  seen: ReadonlySet<string>,
  color: (url: string) => string | null,
  now: number,
): MapPoint<Mark>[] {
  const out: MapPoint<Mark>[] = []
  for (const r of rows) {
    if (!isGeo(r.geo)) continue
    const key = relayKey(r.url)
    const lines = [
      `${r.state} · seen by ${r.seenBy} ${r.seenBy === 1 ? 'monitor' : 'monitors'}`,
      ...(r.rtt.open != null ? [`open ${Math.round(r.rtt.open)} ms`] : []),
      ...(r.country || r.cc ? [String(r.country || r.cc)] : []),
      ...(r.lastSeen ? [`last report ${ago(r.lastSeen * 1000, now)}`] : []),
    ]
    out.push({
      id: key,
      xy: project(r.geo),
      kind: 'relay',
      seen: seen.has(key),
      data: { cls: r.state, color: color(r.url), href: relayPath(r.url), title: r.host, lines, shape: 'dot' },
    })
  }
  return out
}

/**
 * Monitors with a location, as squares. `state` judges a monitor's schedule (default: domain/monitor-view.ts ›
 * monitorState as of `at` seconds); the ring marks active ones ("on schedule"). `used` names the monitors the
 * live view reads.
 */
export function monitorPoints(
  rows: readonly MonitorLike[],
  at: number,
  used: ReadonlySet<string> = new Set(),
  state: (m: MonitorLike) => MonitorState = (m) => monitorState(m, at),
): MapPoint<Mark>[] {
  const out: MapPoint<Mark>[] = []
  for (const m of rows) {
    if (!isGeo(m.geo)) continue
    const s = state(m)
    const lines = [
      s.label,
      ...(m.frequency ? [`reports every ${freqLabel(m.frequency)}`] : []),
      `${m.relaysSeen} ${m.relaysSeen === 1 ? 'relay' : 'relays'} seen`,
      ...(m.lastReport ? [`last report ${ago(m.lastReport * 1000, at * 1000)}`] : []),
      ...(used.has(m.pubkey) ? ['in use for live data'] : []),
    ]
    out.push({
      id: m.pubkey,
      xy: project(m.geo),
      kind: 'monitor',
      seen: s.key === 'on',
      data: { cls: s.cls, color: null, href: m.path, title: monitorTitle(m), lines, shape: 'square' },
    })
  }
  return out
}
