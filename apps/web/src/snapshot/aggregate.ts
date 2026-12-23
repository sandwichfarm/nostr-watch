import {
  SNAPSHOT_VERSION,
  parseSnapshot,
  type Observation,
  type RawEvent,
  type Snapshot,
  type SnapshotMonitor,
  type SnapshotOperator,
  type SnapshotRelay,
  type SnapshotSoftware,
} from './schema.ts'
import { MULTIPLIER, ageOf, parseFrequency, relayLiveness, verdict } from '../domain/freshness.ts'
import { softwareFamily } from '../domain/software-view.ts'
import { lightningAddress } from '../domain/lightning-address.ts'
import { deriveChanges } from './changes.ts'
import { networkOf } from '../domain/relay-network.ts'
export { networkOf }
import { deriveHistory } from './history.ts'
import { imageUrl, relayInfo, relayMedia } from './relay-info.ts'
import { factsOf } from './agreement.ts'
import { AgreementTally } from '../domain/agreement.ts'

const HEX64 = /^[0-9a-f]{64}$/
const BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz'

export interface AggregateOptions {
  /** relays another source lists and judges (the API): its state wins, what the reports lack is filled from it, and
      relays no report names are added. Everything derived (operators, software, totals) then covers both. */
  judged?: SnapshotRelay[]
  /** Monitors whose reports and history count (the build's default set). Empty/absent = every announced monitor. */
  monitors?: string[]
  /** nostr.watch monitor names by pubkey (for labelling and the "nostr.watch only" count). */
  named?: Record<string, string>
  /** Active monitors outside `monitors` whose current reports weren't all read (fetch step 2b): count unknown. */
  uncounted?: string[]
  /** Max relays kept in detail (sorted by seenBy desc, then open RTT asc). */
  maxRelays?: number
  /** NIP-66 freshness multiplier (domain/freshness.ts): a report is current while age ≤ frequency × this. */
  multiplier?: number
  /** The time the snapshot is judged at (unix s); defaults to the newest report. */
  now?: number
  /** Relays whose newest report is older than this (s) are dead: counted, not kept. Default 30 days. */
  deadThresholdS?: number
  /** ISO time the events were fetched; defaults to `now`. */
  fetchedAt?: string
  source?: Snapshot['meta']['source']
  mode?: Snapshot['meta']['mode']
  sources?: Snapshot['meta']['sources']
  degraded?: string[]
  provenance?: Snapshot['meta']['provenance']
  counts?: Record<string, number>
  elapsedMs?: number
  /** derive history from 1066/1166 in `events` (default true) */
  history?: boolean
}

export const tagValues = (e: RawEvent, k: string): string[] =>
  e.tags.filter((t) => t[0] === k && typeof t[1] === 'string').map((t) => t[1] as string)

export const label = (e: RawEvent, ns: string): string | null =>
  e.tags.find((t) => t[0] === 'l' && t[2] === ns && typeof t[1] === 'string')?.[1] ?? null

export function decodeGeohash(hash: string): [number, number] | null {
  if (!hash || !/^[0-9bcdefghjkmnpqrstuvwxyz]+$/.test(hash)) return null
  const lat = [-90, 90]
  const lon = [-180, 180]
  let even = true
  for (const ch of hash) {
    const v = BASE32.indexOf(ch)
    for (let b = 4; b >= 0; b--) {
      const bit = (v >> b) & 1
      const r = even ? lon : lat
      const mid = (r[0]! + r[1]!) / 2
      if (bit) r[0] = mid
      else r[1] = mid
      even = !even
    }
  }
  const round = (n: number) => Math.round(n * 1000) / 1000
  return [round((lat[0]! + lat[1]!) / 2), round((lon[0]! + lon[1]!) / 2)]
}

const longestGeohash = (e: RawEvent) =>
  tagValues(e, 'g').sort((a, b) => b.length - a.length || (a < b ? -1 : 1))[0]

export function median(xs: number[]): number | null {
  if (xs.length === 0) return null
  const s = [...xs].sort((a, b) => a - b)
  const mid = s.length >> 1
  return s.length % 2 ? s[mid]! : Math.floor((s[mid - 1]! + s[mid]!) / 2)
}

const int = (v: string | undefined): number | null => (v && /^\d+$/.test(v) ? Number(v) : null)
const str = (v: unknown, max: number): string | null =>
  typeof v === 'string' && v.trim() ? v.slice(0, max) : null
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

type Profile = {
  name: string | null
  nip05: string | null
  about: string | null
  picture?: string
  lud16?: string
}
const NO_PROFILE: Profile = { name: null, nip05: null, about: null }

function profileOf(content: string): Profile {
  try {
    const c = JSON.parse(content) as Record<string, unknown>
    if (!c || typeof c !== 'object') return NO_PROFILE
    const nip05 = str(c.nip05, 120)?.trim().toLowerCase() ?? null
    const picture = imageUrl(c.picture)
    const lud16 = lightningAddress(c.lud16)
    return {
      name: str(c.display_name, 40) ?? str(c.displayName, 40) ?? str(c.name, 40),
      // a claimed identifier only (name@domain or domain): nothing here verifies it
      nip05: nip05 && /^(?:[\w.+-]+@)?[\w-]+(?:\.[\w-]+)+$/.test(nip05) ? nip05 : null,
      about: str(c.about, 600)?.trim() || null,
      ...(picture ? { picture } : {}),
      ...(lud16 ? { lud16 } : {}),
    }
  } catch {
    return NO_PROFILE
  }
}

/** Latest event per (pubkey, kind[, d]) — NIP-01 replaceable semantics. */
function latestBy<T extends RawEvent>(events: T[], key: (e: T) => string): Map<string, T> {
  const out = new Map<string, T>()
  for (const e of events) {
    const k = key(e)
    const prev = out.get(k)
    if (!prev || e.created_at > prev.created_at || (e.created_at === prev.created_at && e.id < prev.id))
      out.set(k, e)
  }
  return out
}

/** A relay URL's key: lowercase host, no trailing slash (wss://a.b/ and wss://A.b are one relay). */
export function relayUrlKey(u: string): string | null {
  if (!/^wss?:\/\/[^\s]+$/.test(u)) return null
  try {
    const x = new URL(u.trim())
    if (x.protocol !== 'wss:' && x.protocol !== 'ws:') return null
    return `${x.protocol}//${x.host.toLowerCase()}${x.pathname.replace(/\/+$/, '')}${x.search}`
  } catch {
    return null
  }
}

/** The URL a relay is listed under, from its key: a bare host gets its trailing slash back. */
const listedUrl = (key: string): string => (/^wss?:\/\/[^/?]+$/.test(key) ? `${key}/` : key)

const parseDuration = (d: string) => {
  const m = /^(\d+)([mhd])$/.exec(d)
  return m ? Number(m[1]) * { m: 60, h: 3600, d: 86400 }[m[2] as 'm' | 'h' | 'd'] : null
}
export const durationS = (d: string, fallback: number) => parseDuration(d) ?? fallback

/**
 * Pure, deterministic aggregation of raw NIP-66 events into a Snapshot (findings §4).
 * - Monitors are the authors of a 10166 with a valid `frequency`; reports by anyone else are ignored and counted.
 * - Each report is judged against its own monitor's frequency × the multiplier (domain/freshness.ts).
 * - History (uptime, RTT series, trends) comes from 1066/1166 in `events` (snapshot/history.ts).
 * Never synthesizes data: anything NIP-66 does not carry is left out or null.
 */
export function aggregate(events: RawEvent[], opts: AggregateOptions): Snapshot {
  const multiplier = opts.multiplier ?? MULTIPLIER.default
  const named = opts.named ?? {}
  const deadAfter = opts.deadThresholdS ?? 30 * 86400

  const profiles = new Map<string, Profile>()
  for (const [pk, e] of latestBy(
    events.filter((e) => e.kind === 0),
    (e) => e.pubkey,
  ))
    profiles.set(pk, profileOf(e.content))

  const monitors = new Map<string, SnapshotMonitor>()
  let invalidAnnouncements = 0
  for (const e of latestBy(
    events.filter((e) => e.kind === 10166),
    (e) => e.pubkey,
  ).values()) {
    const frequency = parseFrequency(tagValues(e, 'frequency')[0])
    if (frequency === null) {
      invalidAnnouncements++
      continue
    }
    const g = longestGeohash(e)
    const profile = profiles.get(e.pubkey)
    monitors.set(e.pubkey, {
      pubkey: e.pubkey,
      name: named[e.pubkey] ?? profile?.name ?? null,
      ...(profile?.lud16 ? { lud16: profile.lud16 } : {}),
      nostrwatch: e.pubkey in named,
      frequency,
      checks: [...new Set(tagValues(e, 'c'))].sort(cmp),
      networks: tagValues(e, 'n').length ? [...new Set(tagValues(e, 'n'))].sort(cmp) : ['clearnet'],
      geo: g ? decodeGeohash(g) : null,
      announced: e.created_at,
      relaysSeen: 0,
      lastReport: null,
    })
  }

  const all30166 = events.filter((e) => e.kind === 30166 && relayUrlKey(tagValues(e, 'd')[0] ?? '') !== null)
  const newestAt = all30166.reduce((m, e) => Math.max(m, e.created_at), 0)
  const now = opts.now ?? newestAt
  let unannounced = 0
  let future = 0
  const allow = new Set(opts.monitors ?? [])
  const selected = (pk: string) => allow.size === 0 || allow.has(pk)
  let unselected = 0
  const reports = all30166.filter((e) => {
    if (!monitors.has(e.pubkey)) return (unannounced++, false)
    if (!selected(e.pubkey)) return (unselected++, false)
    if (ageOf(e.created_at, now) === null) return (future++, false)
    return true
  })
  const snapshotAt = Math.min(
    now,
    reports.reduce((m, e) => Math.max(m, e.created_at), 0),
  )
  // the other announced monitors' reports (fetch step 2b): their newest report time and the relays they currently
  // report (current = within that monitor's own frequency × the multiplier), kept on the monitor; never relay rows
  const uncounted = new Set(opts.uncounted ?? [])
  const otherCurrent = new Map<string, Map<string, RawEvent>>()
  for (const e of all30166) {
    const m = monitors.get(e.pubkey)
    if (!m || selected(e.pubkey) || ageOf(e.created_at, now) === null) continue
    m.lastReport = Math.max(m.lastReport ?? 0, e.created_at)
    if (verdict(e.created_at, m.frequency, multiplier, now) !== 'current') continue
    const current = otherCurrent.get(e.pubkey) ?? new Map<string, RawEvent>()
    const key = relayUrlKey(tagValues(e, 'd')[0]!)!
    if ((current.get(key)?.created_at ?? -1) < e.created_at) current.set(key, e)
    otherCurrent.set(e.pubkey, current)
  }
  if (allow.size)
    for (const m of monitors.values())
      if (!selected(m.pubkey)) {
        const current = otherCurrent.get(m.pubkey)
        m.relaysReported = current && !uncounted.has(m.pubkey) ? current.size : null
        if (current)
          m.reports = [...current]
            .map(([key, e]): [string, number | null] => [listedUrl(key), int(tagValues(e, 'rtt-open')[0])])
            .sort(([a], [b]) => cmp(a, b))
      }

  // one report per (monitor, relay): the newest
  const perPair = latestBy(reports, (e) => `${e.pubkey} ${relayUrlKey(tagValues(e, 'd')[0]!)}`)
  const byRelay = new Map<string, RawEvent[]>()
  for (const e of perPair.values()) {
    const k = relayUrlKey(tagValues(e, 'd')[0]!)!
    const list = byRelay.get(k) ?? []
    list.push(e)
    byRelay.set(k, list)
  }

  // how often each monitor's facts match the others' on the same relays (domain/agreement.ts): the build's
  // monitors against each other, then each other announced monitor's current reports against the build's. Same
  // basis as a relay's RTT: the current reports when there are any (an old report of a since-upgraded relay would
  // disagree on its version and NIPs), else every report.
  const tally = new AgreementTally()
  const factsBy = new Map<string, { monitor: string; facts: ReturnType<typeof factsOf> }[]>()
  for (const [key, es] of byRelay) {
    if (now - Math.max(...es.map((e) => e.created_at)) > deadAfter) continue // dead relays are counted, not kept
    const current = es.filter(
      (e) => verdict(e.created_at, monitors.get(e.pubkey)!.frequency, multiplier, now) === 'current',
    )
    const reports = (current.length ? current : es).map((e) => ({ monitor: e.pubkey, facts: factsOf(e) }))
    factsBy.set(key, reports)
    tally.addRelay(reports)
  }
  for (const [pk, current] of otherCurrent)
    for (const [key, e] of current) {
      const others = factsBy.get(key)
      if (others)
        tally.add(
          pk,
          factsOf(e),
          others.map((o) => o.facts),
        )
    }
  for (const m of monitors.values()) {
    const t = tally.of(m.pubkey)
    if (t) m.agreement = t
  }

  const reportedAt = new Map<string, Map<string, number>>()
  const relays: SnapshotRelay[] = []
  let dead = 0
  for (const [key, es] of byRelay) {
    es.sort((a, b) => b.created_at - a.created_at || cmp(a.pubkey, b.pubkey))
    const latest = es[0]!
    if (now - latest.created_at > deadAfter) {
      dead++
      continue
    }
    reportedAt.set(key, new Map(es.map((e) => [e.pubkey, e.created_at])))
    const url = listedUrl(key)
    let info: Record<string, unknown> = {}
    let hasInfo = false
    try {
      const parsed: unknown = latest.content ? JSON.parse(latest.content) : {}
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
        info = parsed as Record<string, unknown>
      hasInfo = Object.keys(info).length > 0
    } catch {
      /* malformed NIP-11 content is ignored */
    }
    const observations: Observation[] = es
      .map((e) => ({
        monitor: e.pubkey,
        open: int(tagValues(e, 'rtt-open')[0]),
        read: int(tagValues(e, 'rtt-read')[0]),
        write: int(tagValues(e, 'rtt-write')[0]),
        at: e.created_at,
      }))
      .sort((a, b) => cmp(a.monitor, b.monitor))
    for (const o of observations) {
      const m = monitors.get(o.monitor)!
      m.relaysSeen++
      m.lastReport = Math.max(m.lastReport ?? 0, o.at)
    }
    const judged = observations.map((o) => ({ ...o, frequency: monitors.get(o.monitor)!.frequency }))
    const state = relayLiveness(judged, multiplier, now)
    // RTT from the monitors whose reports are current; when none are, from every report (labelled by state)
    const current = judged.filter((o) => verdict(o.at, o.frequency, multiplier, now) === 'current')
    const basis = current.length ? current : judged
    const med = (k: 'open' | 'read' | 'write') =>
      median(basis.map((o) => o[k]).filter((v): v is number => v !== null))
    const softUrl = tagValues(latest, 's')[0] ?? null
    const g = longestGeohash(latest)
    const pTags = tagValues(latest, 'p').filter((p) => HEX64.test(p))
    const operator =
      typeof info.pubkey === 'string' && HEX64.test(info.pubkey) ? info.pubkey : (pTags[0] ?? null)
    const req = new Set(tagValues(latest, 'R'))
    const limitation =
      info.limitation && typeof info.limitation === 'object'
        ? (info.limitation as Record<string, unknown>)
        : null
    const proto = url.startsWith('wss://') ? 'wss' : 'ws'
    relays.push({
      url,
      host: url.replace(/^wss?:\/\//, '').replace(/\/+$/, ''),
      proto,
      network: tagValues(latest, 'n')[0] ?? networkOf(url),
      name: str(info.name, 80),
      description: str(info.description, 400),
      contact: str(info.contact, 120),
      software: {
        url: softUrl,
        family: softwareFamily(softUrl ?? (typeof info.software === 'string' ? info.software : null)),
        version: label(latest, 'nip11.version') ?? str(info.version, 24),
      },
      nips: [
        ...new Set(
          tagValues(latest, 'N')
            .map(int)
            .filter((n): n is number => n !== null),
        ),
      ].sort((a, b) => a - b),
      rtt: { open: med('open'), read: med('read'), write: med('write') },
      observations,
      cc: label(latest, 'countryCode'),
      country: label(latest, 'countryName'),
      geo: g ? decodeGeohash(g) : null,
      isp: label(latest, 'host.isp'),
      asn: label(latest, 'host.as'),
      operator,
      requirements: {
        auth: req.has('auth'),
        payment: req.has('payment'),
        pow: req.has('pow'),
        writes: req.has('writes') || Boolean(limitation?.restricted_writes),
      },
      seenBy: current.length,
      lastSeen: latest.created_at,
      state,
      info: relayInfo(info, hasInfo, g),
      ...(hasInfo && relayMedia(info) ? { media: relayMedia(info) } : {}),
    })
  }

  if (opts.judged) {
    const byKey = new Map(relays.map((r) => [relayUrlKey(r.url)!, r]))
    for (const j of opts.judged) {
      const r = byKey.get(relayUrlKey(j.url)!)
      if (!r) {
        relays.push({ ...j })
        continue
      }
      r.state = j.state
      r.lastSeen = Math.max(r.lastSeen, j.lastSeen)
      r.cc ??= j.cc
      r.geo ??= j.geo
      r.rtt = {
        open: r.rtt.open ?? j.rtt.open,
        read: r.rtt.read ?? j.rtt.read,
        write: r.rtt.write ?? j.rtt.write,
      }
      if (!r.software.family) r.software = j.software
      if (!r.nips.length) r.nips = j.nips
    }
  }

  // history from 1066 (rstate aggregates first, else raw) on each monitor's own cadence
  const frequency = new Map([...monitors].filter(([pk]) => selected(pk)).map(([pk, m]) => [pk, m.frequency]))
  const hist =
    opts.history === false
      ? null
      : deriveHistory({ events, frequency, multiplier, now, reportedAt, key: relayUrlKey })
  if (hist)
    for (const r of relays) {
      const h = hist.relays.get(relayUrlKey(r.url)!)
      if (!h) continue
      r.uptime30d = h.uptime30d
      r.uptimeDays = h.uptimeDays
      r.rttSeries = h.rttSeries
      r.rttDelta24h = h.rttDelta24h
    }

  relays.sort(
    (a, b) =>
      STATE_RANK[a.state] - STATE_RANK[b.state] ||
      b.seenBy - a.seenBy ||
      (a.rtt.open ?? 1e9) - (b.rtt.open ?? 1e9) ||
      cmp(a.url, b.url),
  )
  const all = relays
  const kept = opts.maxRelays ? relays.slice(0, opts.maxRelays) : relays

  const opMap = new Map<string, string[]>()
  for (const r of all) if (r.operator) opMap.set(r.operator, [...(opMap.get(r.operator) ?? []), r.url])
  const operators: SnapshotOperator[] = [...opMap]
    .map(([pubkey, urls]) => {
      const p = profiles.get(pubkey) ?? NO_PROFILE
      return {
        pubkey,
        name: p.name,
        nip05: p.nip05,
        about: p.about,
        ...(p.picture ? { picture: p.picture } : {}),
        ...(p.lud16 ? { lud16: p.lud16 } : {}),
        relays: urls.sort(cmp),
      }
    })
    .sort((a, b) => b.relays.length - a.relays.length || cmp(a.pubkey, b.pubkey))

  const swMap = new Map<string, SnapshotSoftware>()
  for (const r of all) {
    const fam = r.software.family
    if (!fam) continue
    const s = swMap.get(fam) ?? { family: fam, url: r.software.url, relays: 0, versions: {} }
    s.relays++
    const v = r.software.version ?? 'unknown'
    s.versions[v] = (s.versions[v] ?? 0) + 1
    swMap.set(fam, s)
  }
  const software = [...swMap.values()]
    .map((s) => ({
      ...s,
      versions: Object.fromEntries(Object.entries(s.versions).sort(([a], [b]) => cmp(a, b))),
    }))
    .sort((a, b) => b.relays - a.relays || cmp(a.family, b.family))

  const count = (st: SnapshotRelay['state']) => all.filter((r) => r.state === st).length
  const monitorList = [...monitors.values()].sort(
    (a, b) => Number(b.nostrwatch) - Number(a.nostrwatch) || cmp(a.pubkey, b.pubkey),
  )
  const byNetwork: Record<string, { relays: number; online: number }> = {}
  for (const r of all) {
    const n = (byNetwork[r.network] ??= { relays: 0, online: 0 })
    n.relays++
    if (r.state === 'online') n.online++
  }
  const onlineNostrwatch = all.filter(
    (r) =>
      r.state === 'online' &&
      r.observations.some(
        (o) =>
          o.monitor in named &&
          verdict(o.at, monitors.get(o.monitor)!.frequency, multiplier, now) === 'current',
      ),
  ).length

  const provenance = { ...(opts.provenance ?? {}) }
  if (hist && !provenance.history)
    provenance.history = {
      source: hist.source,
      note: hist.source === 'none' ? 'no monitor publishes 1066 history' : null,
      monitors: hist.monitors.length,
    }
  if (hist && !provenance.trends)
    provenance.trends = {
      source: hist.trendSource,
      note: hist.trendSource === 'none' ? 'no 1166 snapshots or 1066 heartbeats' : null,
      monitors: hist.trendMonitors.length,
    }

  // absent when there was no history to read: that isn't "nothing changed"
  const listed = new Map(kept.map((r) => [relayUrlKey(r.url)!, r.url]))
  const changes =
    hist && hist.source !== 'none'
      ? deriveChanges({
          events,
          monitors: frequency,
          now,
          url: (u) => listed.get(relayUrlKey(u) ?? '') ?? null,
        })
      : null

  return parseSnapshot({
    snapshotVersion: SNAPSHOT_VERSION,
    meta: {
      snapshotAt,
      fetchedAt: opts.fetchedAt ?? new Date(now * 1000).toISOString(),
      source: opts.source ?? 'nip66',
      ...(opts.mode ? { mode: opts.mode } : {}),
      ...(Object.keys(provenance).length ? { provenance } : {}),
      freshnessMultiplier: multiplier,
      ...(opts.elapsedMs !== undefined ? { elapsedMs: opts.elapsedMs } : {}),
      sources: opts.sources ?? { relays: [], indexers: [] },
      counts: {
        ...(opts.counts ?? {}),
        events30166: reports.length,
        events10166: monitors.size,
        invalidAnnouncements,
        unannouncedReports: unannounced,
        unselectedReports: unselected,
        monitorsSelected: [...monitors.keys()].filter(selected).length,
        futureReports: future,
        profiles: profiles.size,
        relaysObserved: all.length,
        relaysDead: dead,
        relaysInSnapshot: kept.length,
        onlineNostrwatch,
      },
      degraded: [...(opts.degraded ?? [])].sort(cmp),
      synthesized: [],
    },
    network: {
      relays: all.length,
      online: count('online'),
      stale: count('stale'),
      offline: count('offline'),
      monitors: monitors.size,
      operators: operators.length,
      software: software.length,
      medianOpen: median(
        all
          .filter((r) => r.state === 'online')
          .map((r) => r.rtt.open)
          .filter((v): v is number => v !== null),
      ),
      byNetwork: Object.fromEntries(Object.entries(byNetwork).sort(([a], [b]) => cmp(a, b))),
      ...(hist ? { trends: hist.trends } : {}),
    },
    relays: kept,
    monitors: monitorList,
    operators,
    software,
    ...(changes ? { changes } : {}),
  })
}

const STATE_RANK: Record<SnapshotRelay['state'], number> = { online: 0, stale: 1, offline: 2 }
