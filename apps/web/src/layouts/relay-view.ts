// Build-time view models for the relay section (mockups js/relaysec.js and js/pages/relay*.js), computed from
// the build snapshot only. Where the snapshot carries no series (rtt history, uptime, per-monitor NIP-11 hashes,
// DNS, geohashes) the models say so instead of inventing values; the pages render the mockup's empty state.
import { num, type NumMode } from '../domain/format.ts'
import { encodeState, defaultState } from '../table/url-state.ts'
import { monitorPath, operatorLabel, operatorPath, softwarePath } from '../seo/routes.ts'
import { relayPath } from '../domain/relay-path.ts'
import { uptimeCell } from '../ui/svg.ts'
import type { Observation, Snapshot, SnapshotMonitor, SnapshotRelay } from '../snapshot/schema.ts'

/** Where a relay's updates are read in the browser (islands/relay/Updates.svelte): the NIP-66 relays, the default
 * monitors and their names. */
export function updatesSource(
  snap: Snapshot,
  relays: readonly string[],
  defaults: readonly string[],
): { relays: string[]; monitors: string[]; names: Record<string, string> } {
  const byPk = new Map(snap.monitors.map((m) => [m.pubkey, m]))
  const names: Record<string, string> = {}
  for (const pk of defaults) {
    const name = byPk.get(pk)?.name
    if (name) names[pk] = name.slice(0, 60)
  }
  return { relays: [...relays], monitors: [...defaults], names }
}

/** The NIPs the overview's nips tile draws as cells (mockups js/pages/relay.js › nipCells). */
export const NIP_CELLS = [1, 2, 4, 9, 11, 17, 40, 42, 45, 50, 59, 65, 70, 77] as const

export const monitorName = (m: Pick<SnapshotMonitor, 'pubkey' | 'name'> | undefined, pk: string): string =>
  m?.name ?? pk.slice(0, 12)

/** Median as the mockup takes it: the upper middle of the sorted values. */
export function upperMedian(values: (number | null)[]): number | null {
  const v = values.filter((x): x is number => x != null).sort((a, b) => a - b)
  return v.length ? v[Math.floor(v.length / 2)]! : null
}

export function spread(values: (number | null)[]): number {
  const v = values.filter((x): x is number => x != null)
  return v.length > 1 ? Math.max(...v) - Math.min(...v) : 0
}

/** Thousands separators, as the mockup's fmtN. */
export const fmtN = (n: number | null | undefined, mode: NumMode = 'en'): string =>
  n == null || !Number.isFinite(n) ? '—' : num(n, mode)

/** /relays/ filtered to relays that support a NIP (the mockup's nip chips). */
export const nipHref = (n: number): string =>
  `/relays/?${encodeState({ ...defaultState(), filter: { mode: 'and', items: [{ f: 'nips', op: 'all', v: [n] }] } })}`

export interface Hero {
  place: string
  operator: { href: string; label: string } | null
  software: { href: string; label: string } | null
  reported: number
  monitors: number
}

export function heroOf(r: SnapshotRelay, snap: Snapshot): Hero {
  const op = r.operator ? snap.operators.find((o) => o.pubkey === r.operator) : undefined
  const place = [r.cc?.toLowerCase(), r.isp, r.asn?.split(' ')[0]].filter(Boolean).join(' · ')
  return {
    place: place || 'location unknown',
    operator: r.operator
      ? { href: operatorPath(r.operator), label: operatorLabel(r.operator, op?.name) }
      : null,
    software: r.software.family
      ? {
          href: softwarePath(r.software.family),
          label: `${r.software.family} ${r.software.version ?? ''}`.trim(),
        }
      : null,
    reported: r.observations.length || r.seenBy,
    monitors: snap.monitors.length,
  }
}

export interface MonRow {
  monitor: string
  name: string
  href: string
  value: number | null
  /** bar width in percent of the slowest monitor */
  pct: number
  at: number
}

/** Per-monitor rows for one RTT key, fastest first; monitors without a value last (overview) or dropped (checks). */
export function monRows(
  r: SnapshotRelay,
  snap: Snapshot,
  key: 'open' | 'read' | 'write',
  keepEmpty = true,
): MonRow[] {
  const byPk = new Map(snap.monitors.map((m) => [m.pubkey, m]))
  const max = Math.max(1, ...r.observations.map((o) => o[key] ?? 0))
  return r.observations
    .filter((o) => keepEmpty || o[key] != null)
    .slice()
    .sort((a, b) => (a[key] ?? 1e9) - (b[key] ?? 1e9) || (a.monitor < b.monitor ? -1 : 1))
    .map((o) => ({
      monitor: o.monitor,
      name: monitorName(byPk.get(o.monitor), o.monitor),
      href: monitorPath(o.monitor),
      value: o[key],
      pct: o[key] ? Math.max(3, (o[key]! / max) * 100) : 0,
      at: o.at,
    }))
}

/** "agrees" or "outlier" against the median (mockups js/pages/relay-checks.js › rttPanel). */
export const outlier = (v: number, med: number | null): boolean =>
  med != null && med > 0 && Math.abs(v - med) / med > 0.6

export type Tone = 'ok' | 'warn' | 'muted'
export interface SumRow {
  k: string
  v: string
  tone: Tone
}

/** The overview's checks summary. The site keeps no NIP-11 hashes or DNS answers per monitor. */
export function checkSummary(r: SnapshotRelay): SumRow[] {
  const n = r.observations.length
  const open = r.observations.filter((o) => o.open != null).length
  const read = r.observations.filter((o) => o.read != null).length
  return [
    { k: 'open', v: `${open} of ${n} monitors connected`, tone: n && open === n ? 'ok' : 'warn' },
    { k: 'read', v: `${read} of ${n} monitors read events`, tone: read ? 'ok' : 'warn' },
    {
      k: 'write',
      v: r.rtt.write == null ? 'not tested by any monitor' : `${fmtN(r.rtt.write)} ms`,
      tone: 'muted',
    },
    { k: 'info', v: 'see the info tab for the live document', tone: 'muted' },
    { k: 'dns', v: 'not shown yet', tone: 'muted' },
    { k: 'ssl', v: 'not in NIP-66 reports yet', tone: 'muted' },
  ]
}

export interface Peer {
  url: string
  host: string
  state: SnapshotRelay['state']
  open: number | null
  href: string
}

export interface Peers {
  operator: Peer[]
  software: Peer[]
  network: Peer[]
}

export function peersOf(r: SnapshotRelay, snap: Snapshot, n = 5): Peers {
  const same = (fn: (x: SnapshotRelay) => boolean): Peer[] =>
    snap.relays
      .filter((x) => x.url !== r.url && fn(x))
      .slice(0, n)
      .map((x) => ({
        url: x.url,
        host: x.host,
        state: x.state,
        open: x.rtt.open,
        href: relayPath(x.url) ?? '/relays/',
      }))
  return {
    operator: r.operator ? same((x) => x.operator === r.operator) : [],
    software: r.software.family ? same((x) => x.software.family === r.software.family) : [],
    network: r.asn ? same((x) => x.asn === r.asn) : [],
  }
}

export type CheckState = 'ok' | 'part' | 'none' | 'na'
export interface CheckTile {
  k: string
  kpi: string
  note: string
  state: CheckState
}

/** The checks strip (mockups js/pages/relay-checks.js › strip); checks the snapshot doesn't carry are `na`. */
export function checkStrip(r: SnapshotRelay): CheckTile[] {
  const n = r.observations.length
  const rtt = (k: 'open' | 'read' | 'write', what: string): CheckTile => {
    const got = r.observations.filter((o) => o[k] != null).length
    const state: CheckState = got === 0 ? 'none' : got === n ? 'ok' : 'part'
    return { k, kpi: `${got}/${n}`, note: state === 'none' ? 'no monitor ran it' : what, state }
  }
  const na = (k: string, note: string): CheckTile => ({ k, kpi: '—', note, state: 'na' })
  return [
    rtt('open', 'WebSocket connects'),
    rtt('read', 'a REQ returns EOSE'),
    rtt('write', 'an EVENT is accepted (OK true)'),
    na('info', 'not shown per monitor'),
    na('dns', 'not shown per monitor'),
    na('geo', 'not shown per monitor'),
    na('ssl', 'not in NIP-66 yet'),
  ]
}

/** Great-circle distance in km between [lat, lon] pairs. */
export function km(a: [number, number], b: [number, number]): number {
  const R = 6371
  const rad = Math.PI / 180
  const dLa = (b[0] - a[0]) * rad
  const dLo = (b[1] - a[1]) * rad
  const s = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLo / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(s))
}

export interface DistRow {
  name: string
  href: string
  km: number
  open: number | null
  /** the round trip at 2/3 c in fibre, ms */
  floor: number
}

/** Distance and latency per located monitor (mockups js/pages/relay-geo.js › rows), nearest first. */
export function distanceRows(r: SnapshotRelay, snap: Snapshot): DistRow[] {
  if (!r.geo) return []
  const byPk = new Map(snap.monitors.map((m) => [m.pubkey, m]))
  return r.observations
    .flatMap((o: Observation) => {
      const m = byPk.get(o.monitor)
      if (!m?.geo) return []
      const d = km(m.geo, r.geo!)
      return [
        {
          name: monitorName(m, o.monitor),
          href: monitorPath(o.monitor),
          km: d,
          open: o.open,
          floor: (d * 2) / 200,
        },
      ]
    })
    .sort((a, b) => a.km - b.km)
}

/** The located monitors that reported this relay (the geo map's squares). */
export const reportingMonitors = (r: SnapshotRelay, snap: Snapshot): SnapshotMonitor[] =>
  snap.monitors.filter((m) => m.geo && r.observations.some((o) => o.monitor === m.pubkey))

export interface HistoryView {
  /** 30 daily cells, oldest first; null = unknown */
  days: (number | null)[]
  uptime: number | null
  outageDays: number
  /** open RTT over the last 24 h, from the monitor with the most checks; null without at least two readings */
  open: { points: number[]; by: string } | null
}

/** What the overview draws over time. Only real readings over time: without them there is no line. */
export function historyView(
  r: Pick<SnapshotRelay, 'uptimeDays' | 'uptime30d' | 'rttSeries'> | null,
  nameOf: (monitor: string) => string,
): HistoryView {
  const days: (number | null)[] =
    r?.uptimeDays?.length === 30 ? r.uptimeDays : Array.from({ length: 30 }, () => null)
  const best = (r?.rttSeries ?? [])
    .map((x) => ({ by: nameOf(x.monitor), points: x.points.filter((p): p is number => p != null) }))
    .sort((a, b) => b.points.length - a.points.length)[0]
  return {
    days,
    uptime: r?.uptime30d ?? null,
    // counted as the strip draws them (ui/svg.ts › uptimeCell): a day under 99 % up is a day with an outage
    outageDays: days.filter((d) => uptimeCell(d) === 'part' || uptimeCell(d) === 'down').length,
    open: best && best.points.length > 1 ? best : null,
  }
}
