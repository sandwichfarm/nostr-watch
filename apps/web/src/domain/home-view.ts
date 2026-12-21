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

/** The default monitors (config monitors.defaults) when given, else the nostr.watch fleet. */
const inSet = (m: { pubkey: string; nostrwatch: boolean }, defaults?: ReadonlySet<string>) =>
  defaults ? defaults.has(m.pubkey) : m.nostrwatch

/** The home vitals' counts: countries reported, and the default monitors among those announced. */
export function homeCounts(snap: Pick<Snapshot, 'relays' | 'monitors'>, defaults?: ReadonlySet<string>) {
  return {
    countries: new Set(snap.relays.map((r) => r.cc?.toLowerCase()).filter(Boolean)).size,
    nostrwatch: snap.monitors.filter((m) => inSet(m, defaults)).length,
    announced: snap.monitors.length,
  }
}

/** The default monitors' schedule, judged as of `at` (the snapshot): on schedule, behind, overdue. */
export function scheduleCounts(
  snap: Pick<Snapshot, 'monitors'>,
  at: number,
  defaults?: ReadonlySet<string>,
  multiplier?: number,
) {
  const out = { on: 0, behind: 0, overdue: 0 }
  for (const m of snap.monitors) {
    if (!inSet(m, defaults)) continue
    const k = monitorState(m, at, multiplier).key
    if (k === 'on') out.on++
    else if (k === 'behind') out.behind++
    else out.overdue++
  }
  return out
}

// ---- history (snapshot/history.ts: derived per monitor cadence from NIP-66 1066/1166 events) ----

interface SeriesRelay {
  url: string
  host: string
  state: RelayState
  rttSeries?: readonly { monitor: string; start: number; step: number; points: readonly (number | null)[] }[]
  rttDelta24h?: number | null
}
interface HistoryNote {
  source: string
  note: string | null
  monitors: number
}
export type Mover = { url: string; host: string; delta: number; spark: number[] }

/**
 * Top movers (mockups home.js › movers): online relays with a 24 h open-RTT series, by the largest relative change
 * (first to last point of their best series: snapshot/history.ts › rttDelta24h). Points a monitor missed are
 * skipped in the spark; a series needs two points.
 */
export function topMovers(relays: readonly SeriesRelay[], n = 16): Mover[] {
  const out: Mover[] = []
  for (const r of relays) {
    if (r.state !== 'online' || r.rttDelta24h == null || !Number.isFinite(r.rttDelta24h)) continue
    const best = [...(r.rttSeries ?? [])].sort(
      (a, b) => b.points.filter((p) => p != null).length - a.points.filter((p) => p != null).length,
    )[0]
    const spark = (best?.points ?? []).filter((p): p is number => p != null)
    if (spark.length < 2) continue
    out.push({ url: r.url, host: r.host, delta: r.rttDelta24h, spark })
  }
  return out.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || (a.url < b.url ? -1 : 1)).slice(0, n)
}

/** "rtt +12%" / "rtt −40%" and the tone: faster (negative) is good. */
export const moverText = (d: number) => ({
  text: `rtt ${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(Math.round(d * 100))}%`,
  tone: d < 0 ? ('ok' as const) : ('bad' as const),
})

/** Who the history came from, for a panel's note: "from 1 monitor's nip-66 history" or why there is none. */
export function historyNote(p: HistoryNote | undefined | null): string {
  if (!p || p.source === 'none' || p.monitors === 0)
    return p?.note
      ? `no history: ${p.note}`
      : 'no monitor publishes history (nip-66 kind 1066) for these relays yet'
  const who = `${p.monitors} monitor${p.monitors === 1 ? '' : 's'}`
  const via =
    p.source === 'rstate-events'
      ? 'rstate aggregate events'
      : p.source === 'last-good'
        ? 'last good data'
        : 'nip-66 history'
  return `from ${who}' ${via}${p.note ? ` · ${p.note}` : ''}`.replace("1 monitor' ", "1 monitor's ")
}

export type Trend = {
  spark: number[]
  delta: { text: string; tone: 'ok' | 'bad' | 'muted'; title: string } | null
}

/**
 * A vitals tile's 24 h spark and change (mockups home.js › tile) from the network trends (snapshot/history.ts):
 * the change is last minus first slot; `up` says whether a rise is good. Null slots are skipped; fewer than two
 * points is no trend.
 */
export function trendOf(
  points: readonly (number | null)[] | undefined,
  up: 'good' | 'bad',
  title: string,
): Trend | null {
  const xs = (points ?? []).filter((p): p is number => p != null && Number.isFinite(p))
  if (xs.length < 2) return null
  const d = Math.round(xs[xs.length - 1]! - xs[0]!)
  const tone = d === 0 ? 'muted' : d > 0 === (up === 'good') ? 'ok' : 'bad'
  return { spark: xs, delta: { text: d === 0 ? '±0' : `${d > 0 ? '+' : '−'}${Math.abs(d)}`, tone, title } }
}

// ---- recent changes (snapshot/changes.ts: what monitors saw change on a relay, rtt left out) ----

export interface ChangeLike {
  url: string
  field: 'software' | 'version' | 'pubkey' | 'self' | 'nips' | 'name'
  at: number
  from?: string | null
  to?: string | null
  added?: readonly number[]
  removed?: readonly number[]
}
/** One field's change: its label, what to read, and the full values for the tooltip. */
export interface ChangePart {
  label: string
  text: string
  title: string
}
export interface ChangeRow {
  url: string
  host: string
  /** the relay's newest change */
  at: number
  parts: ChangePart[]
}

const CHANGE_LABEL: Record<ChangeLike['field'], string> = {
  software: 'software',
  version: 'version',
  pubkey: 'owner key',
  self: 'self key',
  nips: 'nips',
  name: 'name',
}
/** What matters most first; a version follows the software it belongs to */
const CHANGE_ORDER: ChangeLike['field'][] = ['pubkey', 'self', 'software', 'version', 'nips', 'name']

const arrow = (
  from: string | null | undefined,
  to: string | null | undefined,
  show: (v: string) => string,
) => {
  if (to === undefined) return 'changed' // too long for the monitor to publish
  if (to === null) return from ? `${show(from)} removed` : 'removed'
  if (from === null) return `${show(to)} added`
  return from === undefined ? `now ${show(to)}` : `${show(from)} → ${show(to)}`
}

export function changePart(c: ChangeLike, family: (url: string) => string | null): ChangePart | null {
  const label = CHANGE_LABEL[c.field]
  if (c.field === 'nips') {
    if (!c.added && !c.removed) return { label, text: 'changed', title: `${label}: changed` }
    const bits = [...(c.added ?? []).map((n) => `+${n}`), ...(c.removed ?? []).map((n) => `−${n}`)]
    if (!bits.length) return null
    const says = [
      c.added?.length ? `now supports nip ${c.added.join(', ')}` : '',
      c.removed?.length ? `no longer supports nip ${c.removed.join(', ')}` : '',
    ]
    return { label, text: bits.join(' '), title: says.filter(Boolean).join('; ') }
  }
  let show = (v: string) => v
  if (c.field === 'pubkey' || c.field === 'self') show = shortHex
  // a software url reads as its family, unless only the url changed
  if (c.field === 'software' && !(c.from && c.to && family(c.from) === family(c.to)))
    show = (v) => family(v) ?? v
  return { label, text: arrow(c.from, c.to, show), title: `${label}: ${arrow(c.from, c.to, (v) => v)}` }
}

const shortHex = (k: string) => `${k.slice(0, 8)}…${k.slice(-4)}`

/** What the panel says when it has no rows: nothing changed, or nobody could say. */
export const noChanges = (changes: readonly ChangeLike[] | undefined): string =>
  changes ? 'no changes reported in the last 24 hours' : 'recent changes are not available right now'

/** Rows in the recent changes panel, built or live */
export const MAX_CHANGE_ROWS = 16

/** Recent changes, one row per relay with everything that changed on it, the newest first. */
export function recentChanges(
  changes: readonly ChangeLike[] | undefined,
  family: (url: string) => string | null,
  n = MAX_CHANGE_ROWS,
): ChangeRow[] {
  const rows = new Map<string, ChangeLike[]>()
  for (const c of changes ?? []) rows.set(c.url, [...(rows.get(c.url) ?? []), c])
  return [...rows]
    .map(([url, cs]) => ({
      url,
      host: hostOf(url),
      at: Math.max(...cs.map((c) => c.at)),
      parts: [...cs]
        .sort((a, b) => CHANGE_ORDER.indexOf(a.field) - CHANGE_ORDER.indexOf(b.field))
        .flatMap((c) => changePart(c, family) ?? []),
    }))
    .filter((r) => r.parts.length > 0)
    .sort((a, b) => b.at - a.at || (a.url < b.url ? -1 : 1))
    .slice(0, n)
}
