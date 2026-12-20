import { verifyEvent } from 'applesauce-core/helpers'
import { parseFrequency, windowOf } from '../../domain/freshness.ts'
import type { RawEvent } from '../schema.ts'
import { changesFilter, changeTags } from '../changes.ts'
import { collect, pageReq, pooled } from './collect.ts'
import { applesauceIo, type Filter, type RelayIo } from './io.ts'

export const KIND = {
  profile: 0,
  relayList: 10002,
  monitor: 10166,
  report: 30166,
  history: 1066,
  network: 1166,
} as const

/** `O` values that mark a 1066 transition: relaymon writes init/up/down, rstate online/offline. */
export const TRANSITIONS = ['init', 'up', 'down', 'online', 'offline']

/** The display ranges the UI shows. They bound what is fetched for display; freshness never uses them. */
export const RANGE = { uptimeDays: 30, rttHours: 24, changeHours: 24 } as const

export interface FetchOptions {
  /** NIP-66 seed relays (config sources.nip66.relays). */
  seeds: string[]
  /** relays for kind 0 / 10002 (config sources.nip66.indexers). */
  indexers: string[]
  multiplier: number
  /** cap on relays synced beyond the seeds (ranked by how many monitors list them in NIP-65). */
  maxSyncRelays: number
  relayTimeoutMs: number
  timeoutMs: number
  concurrency: number
  /** unix seconds; default now */
  now?: number
  io?: RelayIo
  /** signature check; default applesauce verifyEvent (nostr-tools) */
  verify?: (e: RawEvent) => boolean
  log?: (m: string) => void
  /**
   * The monitors whose reports and history the snapshot takes (config monitors.defaults: the nostr.watch fleet).
   * Other announced monitors are listed (their 10166) but their data stays out; the runtime reads it live when a
   * user selects them. Empty = every announced monitor.
   */
  monitors?: string[]
  /** false: monitors and history only (API mode takes current state from the API) */
  reports?: boolean
}

export interface RelayStat {
  url: string
  method: 'nip77' | 'req' | '-'
  events: number
  complete: boolean
}

export interface FetchResult {
  events: RawEvent[]
  degraded: string[]
  /** relays the reports were collected from, with the method each one used */
  relays: RelayStat[]
  /** relays the history (1066) came from */
  historyRelays: string[]
  /** active monitors outside `monitors` whose current reports couldn't all be read: their relay count is unknown */
  uncounted?: string[]
  counts: Record<string, number>
}

const HEX64 = /^[0-9a-f]{64}$/
const tag = (e: RawEvent, k: string) => e.tags.find((t) => t[0] === k)?.[1]

/** A relay URL we can reach from the build: wss/ws, and not an overlay network the build host can't route. */
export function reachable(url: string): boolean {
  try {
    const u = new URL(url)
    if (u.protocol !== 'wss:' && u.protocol !== 'ws:') return false
    return (
      !/\.(onion|i2p|fips|loki)$/i.test(u.hostname) && !/^(localhost|127\.|10\.|192\.168\.)/.test(u.hostname)
    )
  } catch {
    return false
  }
}

export const normUrl = (u: string) => {
  try {
    const x = new URL(u.trim())
    return `${x.protocol}//${x.host.toLowerCase()}${x.pathname.replace(/\/+$/, '')}`
  } catch {
    return null
  }
}

/** Newest valid event per key; invalid signatures fall through to the next newest. */
function newestVerified(
  events: Iterable<RawEvent>,
  key: (e: RawEvent) => string | null,
  verify: (e: RawEvent) => boolean,
  rejected: { n: number },
): RawEvent[] {
  const groups = new Map<string, RawEvent[]>()
  for (const e of events) {
    const k = key(e)
    if (k === null) continue
    const g = groups.get(k)
    if (g) g.push(e)
    else groups.set(k, [e])
  }
  const out: RawEvent[] = []
  for (const g of groups.values()) {
    g.sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? -1 : 1))
    for (const e of g) {
      if (verify(e)) {
        out.push(e)
        break
      }
      rejected.n++
    }
  }
  return out
}

/**
 * Exhaustive NIP-66 fetch for the build snapshot (findings §4, strategy b; §7 negentropy).
 * 1. Monitors: every 10166 on the seeds and indexers, then on the relays the monitors list in their NIP-65 (10002).
 * 2. Reports: every 30166 by those monitors, with no `since` (addressable: one per monitor and relay), from the seeds
 *    and the monitors' relays. NIP-77 where offered, REQ paging otherwise.
 *    The relay changes (1066 with a `C` tag) are asked for alongside: a handful of events, so they never wait for or
 *    depend on the full history below.
 * 3. History: 1066 transitions over the uptime range and heartbeats over the RTT range plus one cycle of each
 *    monitor's own cadence; 1166 network snapshots (rstate) over the same.
 * 4. Profiles (kind 0) for monitors and operators.
 * Never throws for network trouble: everything partial is reported in `degraded`.
 */
export async function fetchNip66(o: FetchOptions): Promise<FetchResult> {
  const io = o.io ?? applesauceIo()
  const verify = o.verify ?? ((e: RawEvent) => verifyEvent(e as never))
  const log = o.log ?? (() => {})
  const now = o.now ?? Math.floor(Date.now() / 1000)
  const deadline = Date.now() + o.timeoutMs
  const budget = () => Math.max(1000, Math.min(o.relayTimeoutMs, deadline - Date.now()))
  const degraded: string[] = []
  const rejected = { n: 0 }
  const note = (n: string) => degraded.push(n)
  const noNip77 = new Set<string>()

  const reqAll = async (urls: string[], filter: Filter) => {
    const results = await pooled(urls, o.concurrency, (u) =>
      pageReq(io, u, filter, { timeoutMs: budget(), pageSize: 500, untilS: now + 600 }),
    )
    results.forEach((r) => r.notes.forEach(note))
    return results.flatMap((r) => r.events)
  }

  try {
    // 1. monitors
    const seeds = [...new Set(o.seeds.filter(reachable))]
    const meta = [...new Set([...seeds, ...o.indexers.filter(reachable)])]
    const announcements = new Map<string, RawEvent>()
    const addAnnouncements = (evs: RawEvent[]) => {
      for (const e of newestVerified(
        [...evs, ...announcements.values()].filter((e) => e.kind === KIND.monitor),
        (e) => e.pubkey,
        verify,
        rejected,
      ))
        announcements.set(e.pubkey, e)
    }
    addAnnouncements(await reqAll(meta, { kinds: [KIND.monitor] }))
    const lists = new Map<string, RawEvent>()
    const profiles = new Map<string, RawEvent>()
    const addMeta = (evs: RawEvent[]) => {
      for (const e of newestVerified(
        [...evs, ...lists.values(), ...profiles.values()],
        (e) => (e.kind === KIND.relayList || e.kind === KIND.profile ? `${e.kind}:${e.pubkey}` : null),
        verify,
        rejected,
      ))
        (e.kind === KIND.relayList ? lists : profiles).set(e.pubkey, e)
    }
    const metaFor = async (pubkeys: string[], urls: string[]) => {
      for (let i = 0; i < pubkeys.length; i += 250)
        addMeta(
          await reqAll(urls, { kinds: [KIND.profile, KIND.relayList], authors: pubkeys.slice(i, i + 250) }),
        )
    }
    await metaFor([...announcements.keys()], meta)

    // the monitors' NIP-65 relays: read and write markers both count (a monitor publishes to its outbox, and
    // relaymon writes unmarked `r` tags); ranked by how many monitors list each one
    const relaySet = () => {
      const rank = new Map<string, number>()
      for (const e of lists.values()) {
        if (o.monitors?.length && !o.monitors.includes(e.pubkey)) continue
        for (const t of e.tags)
          if (t[0] === 'r' && t[1] && reachable(t[1]) && t[2] !== 'read') {
            const u = normUrl(t[1])
            if (u) rank.set(u, (rank.get(u) ?? 0) + 1)
          }
      }
      const extra = [...rank]
        .filter(([u]) => !seeds.some((s) => normUrl(s) === u))
        .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
        .slice(0, o.maxSyncRelays)
        .map(([u]) => u)
      return [...seeds, ...extra]
    }
    // round 2: announcements on the monitors' own relays may name monitors the seeds don't carry
    let relays = relaySet()
    const extra = relays.filter((u) => !meta.includes(u))
    const before = announcements.size
    addAnnouncements(await reqAll(extra, { kinds: [KIND.monitor] }))
    const fresh = [...announcements.keys()].filter((pk) => !lists.has(pk) && !profiles.has(pk))
    if (fresh.length) await metaFor(fresh, [...meta, ...extra])
    relays = relaySet()
    log(
      `nip66: ${announcements.size} monitor announcements (${announcements.size - before} found on monitor relays), ${relays.length} relays to sync`,
    )

    const allow = new Set(o.monitors ?? [])
    const valid = [...announcements.values()].filter((e) => parseFrequency(tag(e, 'frequency')) !== null)
    const monitors = valid
      .filter((e) => allow.size === 0 || allow.has(e.pubkey))
      .map((e) => e.pubkey)
      .sort()
    const invalid = announcements.size - valid.length
    if (invalid) note(`${invalid} monitor announcements without a valid frequency: their reports are ignored`)
    const silent = [...allow].filter((pk) => !monitors.includes(pk))
    if (silent.length)
      note(
        `${silent.length} configured monitors have no valid 10166 announcement: ${silent.map((p) => p.slice(0, 8)).join(', ')}`,
      )
    if (!monitors.length) {
      note('no selected monitor has an announcement with a valid frequency')
      return { events: [...announcements.values()], degraded, relays: [], historyRelays: [], counts: {} }
    }

    // the checks that saw a change, from every relay the monitors use
    const history = new Map<string, RawEvent>()
    const changes = pooled(relays, o.concurrency, async (url) => {
      const filter = { ...changesFilter(now - RANGE.changeHours * 3600), authors: monitors }
      const r = await pageReq(io, url, filter, { timeoutMs: budget(), untilS: now + 600, maxPages: 20 })
      r.notes.forEach(note)
      // a relay that ignores the tag filter answers with every check: those belong to the history pass
      const found = r.events.filter((e) => e.kind === KIND.history && changeTags(e.tags).length > 0)
      for (const e of found) history.set(e.id, e)
      log(`nip66: ${url} ${found.length} checks with changes${r.complete ? '' : ' (partial)'}`)
    })

    // 2. reports
    const reports = new Map<string, RawEvent>()
    const stats: RelayStat[] = await pooled(o.reports === false ? [] : relays, o.concurrency, async (url) => {
      const r = await collect(
        io,
        url,
        { kinds: [KIND.report], authors: monitors },
        {
          timeoutMs: budget(),
          untilS: now + 600,
          have: [...reports.values()],
        },
      )
      if (r.noNip77) noNip77.add(url)
      r.notes.forEach(note)
      for (const e of r.events) if (e.kind === KIND.report) reports.set(e.id, e)
      log(`nip66: ${url} ${r.method} ${r.events.length} reports${r.complete ? '' : ' (partial)'}`)
      return { url, method: r.method, events: r.events.length, complete: r.complete }
    })
    const keptReports = newestVerified(
      reports.values(),
      (e) => {
        const d = tag(e, 'd')
        const u = d ? normUrl(d) : null
        return u ? `${e.pubkey} ${u}` : null
      },
      verify,
      rejected,
    )

    // 2b. every other announced monitor: its newest report (so the monitors page knows at build time which are active,
    // judged on each one's own frequency × the multiplier), then, for the active ones, its current reports, so the page
    // can say how many relays each reports. Read from the seeds only. Aggregate keeps these out of the relay rows and
    // only tallies them per monitor. NIP-45 COUNT would be cheaper, but the NIP-66 seeds don't offer it.
    const others = valid.filter((e) => !monitors.includes(e.pubkey)).map((e) => e.pubkey)
    const otherReports: RawEvent[] = []
    const uncounted = new Set<string>()
    if (o.reports !== false && others.length && Date.now() < deadline) {
      const probeJobs = others.flatMap((pk) => seeds.map((url) => ({ url, pk })))
      const newest = new Map<string, RawEvent>()
      await pooled(probeJobs, o.concurrency, async ({ url, pk }) => {
        const r = await io.req(url, { kinds: [KIND.report], authors: [pk], limit: 1 }, budget())
        for (const e of r.events)
          if (e.kind === KIND.report && e.pubkey === pk && (newest.get(pk)?.created_at ?? -1) < e.created_at)
            newest.set(pk, e)
      })
      const freq = (pk: string) => parseFrequency(tag(announcements.get(pk)!, 'frequency'))!
      const active = [...newest.values()].filter(
        (e) => e.created_at <= now + 300 && now - e.created_at <= windowOf(freq(e.pubkey), o.multiplier),
      )
      const current = new Map<string, RawEvent>()
      if (Date.now() >= deadline) active.forEach((e) => uncounted.add(e.pubkey))
      else
        await pooled(
          active.flatMap((e) => seeds.map((url) => ({ url, pk: e.pubkey }))),
          o.concurrency,
          async ({ url, pk }) => {
            const r = await pageReq(
              io,
              url,
              { kinds: [KIND.report], authors: [pk], since: now - windowOf(freq(pk), o.multiplier) },
              { timeoutMs: budget(), pageSize: 500, untilS: now + 600 },
            )
            if (!r.complete) uncounted.add(pk)
            for (const e of r.events) if (e.kind === KIND.report && e.pubkey === pk) current.set(e.id, e)
          },
        )
      otherReports.push(
        ...newestVerified(
          [...newest.values(), ...current.values()],
          (e) => {
            const d = tag(e, 'd')
            const u = d ? normUrl(d) : null
            return u ? `${e.pubkey} ${u}` : null
          },
          verify,
          rejected,
        ),
      )
      log(
        `nip66: ${others.length} other monitors probed: ${newest.size} have reports, ${active.length} active, ${current.size} current reports`,
      )
    }

    // 3. history: which relays carry 1066 at all (a cheap probe), then transitions and heartbeats there
    const probes = await pooled(relays, o.concurrency, (url) =>
      io.req(url, { kinds: [KIND.history, KIND.network], authors: monitors, limit: 1 }, budget()),
    )
    const historyRelays = relays.filter((_, i) => probes[i]!.events.length > 0)
    log(`nip66: history (1066/1166) found on ${historyRelays.length} relays: ${historyRelays.join(' ')}`)
    const freqOf = new Map(
      monitors.map((pk) => [pk, parseFrequency(tag(announcements.get(pk)!, 'frequency'))!]),
    )
    await changes
    if (historyRelays.length) {
      const jobs: { url: string; filter: Filter }[] = []
      for (const url of historyRelays) {
        jobs.push({
          url,
          filter: {
            kinds: [KIND.history],
            authors: monitors,
            '#O': TRANSITIONS,
            since: now - RANGE.uptimeDays * 86400,
          },
        })
        // heartbeats: the RTT range plus one cycle of the monitors' own cadence, grouped by frequency
        const byFreq = new Map<number, string[]>()
        for (const pk of monitors) byFreq.set(freqOf.get(pk)!, [...(byFreq.get(freqOf.get(pk)!) ?? []), pk])
        for (const [f, authors] of byFreq) {
          const since = now - RANGE.rttHours * 3600 - windowOf(f, o.multiplier)
          jobs.push({ url, filter: { kinds: [KIND.history, KIND.network], authors, since } })
        }
      }
      await pooled(jobs, o.concurrency, async ({ url, filter }) => {
        const r = await collect(io, url, filter, {
          timeoutMs: budget(),
          untilS: now + 600,
          noSync: noNip77.has(url),
          have: [...history.values()],
        })
        if (r.noNip77) noNip77.add(url)
        r.notes.forEach(note)
        for (const e of r.events) if (e.kind === KIND.history || e.kind === KIND.network) history.set(e.id, e)
        log(
          `nip66: ${url} ${r.method} ${r.events.length} history events${r.complete ? '' : ' (partial)'} ${JSON.stringify({ ...filter, authors: filter.authors?.length })}`,
        )
      })
    }
    const keptHistory = [...history.values()].filter((e) => {
      if (verify(e)) return true
      rejected.n++
      return false
    })
    log(`nip66: ${keptHistory.length} history events from ${historyRelays.length} relays`)

    // 4. operator profiles (monitors' were fetched above)
    const operators = new Set<string>()
    for (const e of keptReports) {
      for (const t of e.tags) if (t[0] === 'p' && HEX64.test(t[1] ?? '')) operators.add(t[1]!)
      try {
        const pk = (JSON.parse(e.content || '{}') as { pubkey?: unknown }).pubkey
        if (typeof pk === 'string' && HEX64.test(pk)) operators.add(pk)
      } catch {
        /* malformed NIP-11 */
      }
    }
    const missing = [...operators].filter((pk) => !profiles.has(pk)).sort()
    if (missing.length && Date.now() < deadline) await metaFor(missing, o.indexers.filter(reachable))

    if (Date.now() >= deadline) note(`timeout after ${o.timeoutMs} ms: partial results`)
    if (rejected.n) note(`${rejected.n} events with invalid signatures dropped`)
    const events = [
      ...profiles.values(),
      ...announcements.values(),
      ...lists.values(),
      ...keptReports,
      ...otherReports,
      ...keptHistory,
    ].sort((a, b) => a.kind - b.kind || b.created_at - a.created_at || (a.id < b.id ? -1 : 1))
    return {
      events,
      degraded,
      relays: stats,
      historyRelays,
      uncounted: [...uncounted].sort(),
      counts: {
        monitorsAnnounced: announcements.size,
        monitorsValid: monitors.length,
        syncRelays: relays.length,
        syncRelaysNip77: stats.filter((s) => s.method === 'nip77').length,
        reportsFetched: reports.size,
        otherMonitorReports: otherReports.length,
        historyEvents: keptHistory.length,
        invalidSignatures: rejected.n,
      },
    }
  } finally {
    if (!o.io) io.close()
  }
}
