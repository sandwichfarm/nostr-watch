// History from kind 1066 (findings §6): uptime from `O` transitions (time-weighted, as relay-chronicle's
// calculateUptime), open-RTT series from heartbeats, network trends from rstate 1166 or raw heartbeats.
// Everything is derived per monitor on that monitor's own cadence (its 10166 frequency × the multiplier);
// the 30-day and 24-hour ranges are the UI's display ranges, never freshness windows. Pure and deterministic.
import { windowOf } from '../domain/freshness.ts'
import type { RawEvent, RttSeries } from './schema.ts'

export const RSTATE_CLIENT = '@nostrwatch/rstate'
const DAY = 86400

export interface HistoryInput {
  /** kind 1066 (and 1166) events by announced monitors */
  events: RawEvent[]
  /** monitor → 10166 frequency (s); only these monitors count */
  frequency: ReadonlyMap<string, number>
  multiplier: number
  now: number
  /** normalized relay key → monitor → newest 30166 time (the current-state evidence) */
  reportedAt: ReadonlyMap<string, ReadonlyMap<string, number>>
  /** normalise a relay URL to the key used in `reportedAt` */
  key: (url: string) => string | null
  days?: number
  hours?: number
}

export interface RelayHistory {
  uptime30d: number | null
  uptimeDays: (number | null)[] | null
  rttSeries: RttSeries[]
  rttDelta24h: number | null
}

export interface NetworkTrend {
  start: number
  step: number
  online: (number | null)[]
  medianOpen: (number | null)[]
}

export interface HistoryResult {
  relays: Map<string, RelayHistory>
  trends: NetworkTrend | null
  /** where history came from: rstate aggregate events, raw 1066, or nothing */
  source: 'rstate-events' | 'nip66' | 'none'
  trendSource: 'rstate-events' | 'nip66' | 'none'
  /** monitors whose 1066 fed the history */
  monitors: string[]
  trendMonitors: string[]
}

const tagOf = (e: RawEvent, k: string) => e.tags.find((t) => t[0] === k)?.[1]
const int = (v: string | undefined) => (v && /^\d+$/.test(v) ? Number(v) : null)
const isRstate = (e: RawEvent) => tagOf(e, 'client') === RSTATE_CLIENT

/** A 1066's transition, normalised: relaymon writes init/up/down, rstate online/offline. */
export function transition(e: RawEvent): 'up' | 'down' | null {
  const o = tagOf(e, 'O')
  if (o === 'up' || o === 'init' || o === 'online') return 'up'
  if (o === 'down' || o === 'offline') return 'down'
  return null
}

const median = (xs: number[]) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m]! : Math.floor((s[m - 1]! + s[m]!) / 2)
}

/** Up intervals for one (monitor, relay) over [from, now]: transitions, then the monitor's freshness at the end. */
export function upIntervals(
  transitions: { at: number; to: 'up' | 'down' }[],
  from: number,
  now: number,
  lastSeen: number | null,
  window: number,
): [number, number][] {
  const ts = [...transitions].sort((a, b) => a.at - b.at)
  const out: [number, number][] = []
  // the state before the first transition is the opposite of it (a `down` means it was up until then)
  let state: 'up' | 'down' | null = ts.length ? (ts[0]!.to === 'up' ? 'down' : 'up') : null
  let since = from
  for (const t of ts) {
    if (t.at < from) {
      state = t.to
      continue
    }
    if (state === 'up' && t.at > since) out.push([since, t.at])
    state = t.to
    since = Math.max(from, t.at)
  }
  if (state === null) {
    // no transition in range: the monitor's reports alone say whether it was up, and only while they were fresh
    if (lastSeen === null) return []
    state = 'up'
  }
  if (state === 'up') {
    // an up period lasts while the monitor keeps reporting: at most its last report + its window
    const end = lastSeen === null ? now : Math.min(now, lastSeen + window)
    if (end > since) out.push([since, end])
  }
  return out
}

/** Seconds of [a, b) covered by the intervals. */
const overlap = (iv: [number, number][], a: number, b: number) =>
  iv.reduce((s, [x, y]) => s + Math.max(0, Math.min(b, y) - Math.max(a, x)), 0)

export function deriveHistory(i: HistoryInput): HistoryResult {
  const days = i.days ?? 30
  const hours = i.hours ?? 24
  const from = i.now - days * DAY
  const dayEnd = Math.floor(i.now / DAY) * DAY + DAY
  const firstDay = dayEnd - days * DAY

  const byMonitor = new Map<string, RawEvent[]>()
  for (const e of i.events) {
    if (e.kind !== 1066 || !i.frequency.has(e.pubkey)) continue
    if (e.created_at > i.now + 300) continue
    byMonitor.set(e.pubkey, [...(byMonitor.get(e.pubkey) ?? []), e])
  }
  // rstate aggregate events (one per relay per schedule, already combined across monitors) win over raw 1066
  const rstate = [...byMonitor].filter(([, es]) => es.some(isRstate))
  const useRstate = rstate.length > 0
  const sources = useRstate
    ? rstate.map(([pk, es]) => [pk, es.filter(isRstate)] as const)
    : [...byMonitor].map(([pk, es]) => [pk, es.filter((e) => !isRstate(e))] as const)

  type Acc = { days: (number | null)[][]; up: number; covered: number; series: RttSeries[] }
  const acc = new Map<string, Acc>()
  const monitorsUsed: string[] = []
  for (const [pk, es] of sources) {
    if (!es.length) continue
    monitorsUsed.push(pk)
    const f = i.frequency.get(pk)!
    const w = windowOf(f, i.multiplier)
    const perRelay = new Map<string, RawEvent[]>()
    for (const e of es) {
      const r = tagOf(e, 'r')
      const k = r ? i.key(r) : null
      if (!k) continue
      perRelay.set(k, [...(perRelay.get(k) ?? []), e])
    }
    // the monitor's history starts at its earliest event in range: earlier days are unknown, not down
    const coverFrom = Math.max(from, Math.min(...es.map((e) => e.created_at)))
    const seriesStart = Math.floor((i.now - hours * 3600) / f) * f
    const slots = Math.floor((i.now - seriesStart) / f) // the slot in progress is left out
    for (const [k, rs] of perRelay) {
      const reported = i.reportedAt.get(k)?.get(pk) ?? null
      const lastBeat = rs.reduce((m, e) => Math.max(m, e.created_at), 0)
      const lastSeen = Math.max(reported ?? 0, lastBeat) || null
      const ts = rs.flatMap((e) => {
        const to = transition(e)
        return to ? [{ at: e.created_at, to }] : []
      })
      // Where this relay's history with this monitor starts. Monitors publish an `init` when they first see a relay
      // and a `down` when it goes away. So if the earliest event in range is a successful heartbeat or a `down`, the
      // relay was already up, back to the monitor's own first event. Anything else (an `init`, an `up` whose `down`
      // may be lost, rstate's events) says nothing about the time before it: unknown, not down.
      const first = rs.reduce((a, e) => (e.created_at < a.created_at ? e : a))
      const wasUp =
        !isRstate(first) &&
        (tagOf(first, 'O') === 'down' || (!tagOf(first, 'O') && int(tagOf(first, 'rtt-open')) !== null))
      const relayFrom = wasUp ? coverFrom : Math.max(coverFrom, first.created_at)
      const iv = upIntervals(ts, relayFrom, i.now, lastSeen, w)
      const a = acc.get(k) ?? { days: [], up: 0, covered: 0, series: [] }
      const row: (number | null)[] = []
      for (let d = 0; d < days; d++) {
        const s = Math.max(firstDay + d * DAY, relayFrom)
        const t = Math.min(firstDay + (d + 1) * DAY, i.now)
        row.push(t > s ? overlap(iv, s, t) / (t - s) : null)
      }
      a.days.push(row)
      a.up += overlap(iv, relayFrom, i.now)
      a.covered += i.now - relayFrom
      // open RTT per slot of this monitor's cadence: the newest heartbeat with rtt-open in the slot
      const points: (number | null)[] = Array.from({ length: slots }, () => null)
      const at: number[] = Array.from({ length: slots }, () => -1)
      for (const e of rs) {
        const v = int(tagOf(e, 'rtt-open'))
        const s = Math.floor((e.created_at - seriesStart) / f)
        if (v === null || s < 0 || s >= slots || e.created_at <= at[s]!) continue
        points[s] = v
        at[s] = e.created_at
      }
      if (points.filter((p) => p !== null).length >= 2)
        a.series.push({ monitor: pk, start: seriesStart, step: f, points })
      acc.set(k, a)
    }
  }

  const relays = new Map<string, RelayHistory>()
  for (const [k, a] of acc) {
    const uptimeDays = Array.from({ length: days }, (_, d) => {
      const vs = a.days.map((r) => r[d]).filter((v): v is number => v !== null && v !== undefined)
      return vs.length ? Math.round((vs.reduce((s, v) => s + v, 0) / vs.length) * 1000) / 1000 : null
    })
    const series = a.series.sort((x, y) => (x.monitor < y.monitor ? -1 : 1))
    const best = [...series].sort(
      (x, y) => y.points.filter((p) => p !== null).length - x.points.filter((p) => p !== null).length,
    )[0]
    let delta: number | null = null
    if (best) {
      const vals = best.points.filter((p): p is number => p !== null)
      if (vals[0]! > 0) delta = Math.round(((vals.at(-1)! - vals[0]!) / vals[0]!) * 1000) / 1000
    }
    relays.set(k, {
      uptime30d: a.covered > 0 ? Math.round((a.up / a.covered) * 1000) / 10 : null,
      uptimeDays: uptimeDays.some((d) => d !== null) ? uptimeDays : null,
      rttSeries: series,
      rttDelta24h: delta,
    })
  }

  // network trends: rstate 1166 (status/online) when published, else the raw heartbeats of the busiest monitor
  let trends: NetworkTrend | null = null
  let trendSource: HistoryResult['trendSource'] = 'none'
  let trendMonitors: string[] = []
  const snaps = i.events
    .filter((e) => e.kind === 1166 && i.frequency.has(e.pubkey) && isRstate(e))
    .sort((a, b) => a.created_at - b.created_at)
  if (snaps.length >= 2) {
    const pk = snaps.at(-1)!.pubkey
    const f = i.frequency.get(pk)!
    const start = Math.floor((i.now - hours * 3600) / f) * f
    const n = Math.floor((i.now - start) / f)
    const online: (number | null)[] = Array.from({ length: n }, () => null)
    for (const e of snaps.filter((e) => e.pubkey === pk)) {
      const s = Math.floor((e.created_at - start) / f)
      const v = int(e.tags.find((t) => t[0] === 'status' && t[1] === 'online')?.[2])
      if (s >= 0 && s < n && v !== null) online[s] = v
    }
    if (online.filter((v) => v !== null).length >= 2) {
      trends = { start, step: f, online, medianOpen: online.map(() => null) }
      trendSource = 'rstate-events'
      trendMonitors = [pk]
    }
  }
  if (!trends) {
    const busiest = sources
      .map(([pk, es]) => [pk, es.filter((e) => int(tagOf(e, 'rtt-open')) !== null)] as const)
      .sort((a, b) => b[1].length - a[1].length)[0]
    if (busiest && busiest[1].length) {
      const [pk, beats] = busiest
      const f = i.frequency.get(pk)!
      const start = Math.floor((i.now - hours * 3600) / f) * f
      const n = Math.floor((i.now - start) / f)
      const relaysIn: Set<string>[] = Array.from({ length: n }, () => new Set())
      const rtts: number[][] = Array.from({ length: n }, () => [])
      for (const e of beats) {
        const s = Math.floor((e.created_at - start) / f)
        const r = tagOf(e, 'r')
        const k = r ? i.key(r) : null
        if (s < 0 || s >= n || !k || relaysIn[s]!.has(k)) continue
        relaysIn[s]!.add(k)
        rtts[s]!.push(int(tagOf(e, 'rtt-open'))!)
      }
      const online = relaysIn.map((s) => (s.size ? s.size : null))
      if (online.filter((v) => v !== null).length >= 2) {
        trends = { start, step: f, online, medianOpen: rtts.map((r) => median(r)) }
        trendSource = useRstate ? 'rstate-events' : 'nip66'
        trendMonitors = [pk]
      }
    }
  }

  return {
    relays,
    trends,
    source: monitorsUsed.length ? (useRstate ? 'rstate-events' : 'nip66') : 'none',
    trendSource,
    monitors: monitorsUsed.sort(),
    trendMonitors,
  }
}
