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

const HEX64 = /^[0-9a-f]{64}$/
const BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz'

export interface AggregateOptions {
  /** Monitor pubkeys whose 30166 reports count. Empty = every announced monitor. */
  monitors: string[]
  /** nostr.watch monitor names by pubkey (for labelling). */
  named?: Record<string, string>
  /** Max relays kept in detail (sorted by seenBy desc, then open RTT asc). */
  maxRelays?: number
  /** Liveness leniency multiplier over the monitor frequency. */
  leniency?: number
  /** ISO time the events were fetched; defaults to the newest event. */
  fetchedAt?: string
  source?: Snapshot['meta']['source']
  sources?: Snapshot['meta']['sources']
  degraded?: string[]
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

export function softwareFamily(url: string | null | undefined): string | null {
  if (!url) return null
  const m = /(?:github|gitlab)\.com\/[^/]+\/([^/#?]+)/.exec(url)
  const name = (m ? m[1]! : url.replace(/\/+$/, '').split('/').pop()!).toLowerCase().replace(/\.git$/, '')
  return name.replace(/[^a-z0-9.-]/g, '-').slice(0, 40) || null
}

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

type Profile = { name: string | null; nip05: string | null; about: string | null }
const NO_PROFILE: Profile = { name: null, nip05: null, about: null }

function profileOf(content: string): Profile {
  try {
    const c = JSON.parse(content) as Record<string, unknown>
    if (!c || typeof c !== 'object') return NO_PROFILE
    const nip05 = str(c.nip05, 120)?.trim().toLowerCase() ?? null
    return {
      name: str(c.display_name, 40) ?? str(c.displayName, 40) ?? str(c.name, 40),
      // a claimed identifier only (name@domain or domain): nothing here verifies it
      nip05: nip05 && /^(?:[\w.+-]+@)?[\w-]+(?:\.[\w-]+)+$/.test(nip05) ? nip05 : null,
      about: str(c.about, 600)?.trim() || null,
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

/**
 * Pure, deterministic aggregation of raw NIP-66 events into a Snapshot.
 * Never synthesizes data: anything NIP-66 does not carry is left out or null.
 */
export function aggregate(events: RawEvent[], opts: AggregateOptions): Snapshot {
  const allow = new Set(opts.monitors)
  const leniency = opts.leniency ?? 3
  const named = opts.named ?? {}

  const profiles = new Map<string, Profile>()
  for (const [pk, e] of latestBy(
    events.filter((e) => e.kind === 0),
    (e) => e.pubkey,
  ))
    profiles.set(pk, profileOf(e.content))

  const monitors = new Map<string, SnapshotMonitor>()
  for (const e of latestBy(
    events.filter((e) => e.kind === 10166),
    (e) => e.pubkey,
  ).values()) {
    const g = longestGeohash(e)
    monitors.set(e.pubkey, {
      pubkey: e.pubkey,
      name: named[e.pubkey] ?? profiles.get(e.pubkey)?.name ?? null,
      nostrwatch: e.pubkey in named,
      frequency: int(tagValues(e, 'frequency')[0]) || 3600,
      checks: [...new Set(tagValues(e, 'c'))].sort(cmp),
      networks: tagValues(e, 'n').length ? [...new Set(tagValues(e, 'n'))].sort(cmp) : ['clearnet'],
      geo: g ? decodeGeohash(g) : null,
      announced: e.created_at,
      relaysSeen: 0,
      lastReport: null,
    })
  }

  const reports = events.filter(
    (e) =>
      e.kind === 30166 &&
      (allow.size === 0 || allow.has(e.pubkey)) &&
      /^wss?:\/\/[^\s]+$/.test(tagValues(e, 'd')[0] ?? ''),
  )
  const snapshotAt = reports.reduce((m, e) => Math.max(m, e.created_at), 0)
  // one report per (monitor, relay): the newest
  const perPair = latestBy(reports, (e) => `${e.pubkey} ${tagValues(e, 'd')[0]}`)
  const byRelay = new Map<string, RawEvent[]>()
  for (const e of perPair.values()) {
    const d = tagValues(e, 'd')[0]!
    const list = byRelay.get(d) ?? []
    list.push(e)
    byRelay.set(d, list)
  }

  const relays: SnapshotRelay[] = []
  for (const [url, es] of byRelay) {
    es.sort((a, b) => b.created_at - a.created_at || cmp(a.pubkey, b.pubkey))
    const latest = es[0]!
    let info: Record<string, unknown> = {}
    try {
      const parsed: unknown = latest.content ? JSON.parse(latest.content) : {}
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
        info = parsed as Record<string, unknown>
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
      const m = monitors.get(o.monitor)
      if (m) {
        m.relaysSeen++
        m.lastReport = Math.max(m.lastReport ?? 0, o.at)
      }
    }
    const med = (k: 'open' | 'read' | 'write') =>
      median(observations.map((o) => o[k]).filter((v): v is number => v !== null))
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
    const freq = Math.max(...es.map((e) => monitors.get(e.pubkey)?.frequency ?? 3600))
    const age = snapshotAt - latest.created_at
    const state: SnapshotRelay['state'] =
      age <= freq * leniency ? 'online' : age <= freq * leniency * 4 ? 'stale' : 'offline'
    const proto = url.startsWith('wss://') ? 'wss' : 'ws'
    relays.push({
      url,
      host: url.replace(/^wss?:\/\//, '').replace(/\/+$/, ''),
      proto,
      network: tagValues(latest, 'n')[0] ?? 'clearnet',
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
      seenBy: new Set(observations.map((o) => o.monitor)).size,
      lastSeen: latest.created_at,
      state,
    })
  }

  relays.sort((a, b) => b.seenBy - a.seenBy || (a.rtt.open ?? 1e9) - (b.rtt.open ?? 1e9) || cmp(a.url, b.url))
  const all = relays
  const kept = opts.maxRelays ? relays.slice(0, opts.maxRelays) : relays

  const opMap = new Map<string, string[]>()
  for (const r of all) if (r.operator) opMap.set(r.operator, [...(opMap.get(r.operator) ?? []), r.url])
  const operators: SnapshotOperator[] = [...opMap]
    .map(([pubkey, urls]) => {
      const p = profiles.get(pubkey) ?? NO_PROFILE
      return { pubkey, name: p.name, nip05: p.nip05, about: p.about, relays: urls.sort(cmp) }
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

  return parseSnapshot({
    snapshotVersion: SNAPSHOT_VERSION,
    meta: {
      snapshotAt,
      fetchedAt: opts.fetchedAt ?? new Date(snapshotAt * 1000).toISOString(),
      source: opts.source ?? 'nip66',
      sources: opts.sources ?? { relays: [], indexers: [] },
      counts: {
        events30166: reports.length,
        events10166: monitors.size,
        profiles: profiles.size,
        relaysObserved: all.length,
        relaysInSnapshot: kept.length,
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
      medianOpen: median(all.map((r) => r.rtt.open).filter((v): v is number => v !== null)),
    },
    relays: kept,
    monitors: monitorList,
    operators,
    software,
  })
}
