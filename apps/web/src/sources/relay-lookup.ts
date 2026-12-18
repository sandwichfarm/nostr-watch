// One relay, read live from the NIP-66 relays and put through the same aggregation the build uses, so a relay that has
// no prerendered page shows the same facts, judged the same way. Never synthesizes a value.
import type { Filter, NostrEvent } from 'applesauce-core/helpers'
import { aggregate, networkOf } from '../snapshot/aggregate.ts'
import { NOSTRWATCH_MONITORS } from '../snapshot/monitors.ts'
import type { Snapshot, SnapshotMonitor, SnapshotRelay } from '../snapshot/schema.ts'
import { KIND_DISCOVERY, KIND_MONITOR } from './nip66.ts'
import { relayKey } from './contract.ts'

export type { Snapshot, SnapshotMonitor, SnapshotRelay }
export { networkOf }

type Sub = { unsubscribe(): void }
type Observer = { next: (e: NostrEvent) => void; error: () => void; complete: () => void }
export type LookupPool = {
  request: (relays: string[], filter: Filter | Filter[]) => { subscribe: (o: Observer) => Sub }
}

const DAY = 86_400
const KIND_HISTORY = 1066
/** the state changes of a 1066 (the tag `O`): asked for on their own, so a relay's page limit can't hide them */
const TRANSITIONS = ['init', 'up', 'down', 'online', 'offline']
/** Judges the reports of monitors that announce nothing; used only when no announced monitor reports the relay. */
const ASSUMED_FREQUENCY_S = DAY

/** once the first report is in, how long the other relays get to add theirs */
const GRACE_MS = 1500

/**
 * Verified events matching `filters`, until every relay sent EOSE or `ms` passed. A report of the relay shortens the
 * wait to GRACE_MS, so one slow relay can't hold back a page that already has its data. Never rejects.
 */
export function collect(
  pool: LookupPool,
  relays: string[],
  filters: Filter[],
  ms: number,
  verify: (e: NostrEvent) => boolean,
  signal?: AbortSignal,
): Promise<NostrEvent[]> {
  return new Promise((done) => {
    const events = new Map<string, NostrEvent>()
    let sub: Sub | undefined
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', finish)
      sub?.unsubscribe()
      done(signal?.aborted ? [] : [...events.values()])
    }
    let timer = setTimeout(finish, ms)
    let shortened = false
    if (signal?.aborted || !relays.length) return finish()
    signal?.addEventListener('abort', finish, { once: true })
    try {
      sub = pool.request(relays, filters).subscribe({
        next: (e) => {
          if (settled) return
          if (!events.has(e.id) && filters.some((f) => f.kinds?.includes(e.kind)) && verify(e))
            events.set(e.id, e)
          if (!shortened && !settled && events.get(e.id)?.kind === KIND_DISCOVERY) {
            shortened = true
            clearTimeout(timer)
            timer = setTimeout(finish, Math.min(ms, GRACE_MS))
          }
        },
        error: finish,
        complete: finish,
      })
      if (settled) sub.unsubscribe()
    } catch {
      finish()
    }
  })
}

/** The `#d` / `#r` values a monitor may have used for this relay (with and without the trailing slash). */
const variants = (url: string): string[] => {
  const k = relayKey(url)
  return [...new Set([url, k, k.replace(/\/$/, '')])]
}

export type LookupOptions = {
  pool: LookupPool
  /** the NIP-66 relays */
  relays: string[]
  /** where profiles are read (the operator's name) */
  indexers?: string[]
  url: string
  /** the monitors this visitor uses */
  monitors: string[]
  multiplier: number
  verify: (e: NostrEvent) => boolean
  now?: number
  ms?: number
  signal?: AbortSignal
}

export type LiveRelay = {
  relay: SnapshotRelay
  /** the monitors behind it, and the operator's profile: what the relay page's view models read */
  snap: Snapshot
}

/** The relay these events describe, or null. The visitor's monitors first, then every announced one, then any. */
export function relayFrom(
  events: NostrEvent[],
  o: Pick<LookupOptions, 'url' | 'monitors' | 'multiplier'> & { now: number },
): LiveRelay | null {
  const key = relayKey(o.url)
  const judge = (es: NostrEvent[], monitors: string[]): LiveRelay | null => {
    const snap = aggregate(es, { monitors, named: NOSTRWATCH_MONITORS, multiplier: o.multiplier, now: o.now })
    const relay = snap.relays.find((r) => relayKey(r.url) === key)
    if (!relay) return null
    // "n of m monitors" counts the monitors this answer was judged with
    const inUse = monitors.length
      ? snap.monitors.filter((m) => monitors.includes(m.pubkey))
      : snap.monitors.filter((m) => relay.observations.some((x) => x.monitor === m.pubkey))
    return { relay, snap: { ...snap, monitors: inUse } }
  }
  const found = (o.monitors.length ? judge(events, o.monitors) : null) ?? judge(events, [])
  if (found) return found
  const announced = new Set(events.filter((e) => e.kind === KIND_MONITOR).map((e) => e.pubkey))
  const silent = [
    ...new Set(
      events.filter((e) => e.kind === KIND_DISCOVERY && !announced.has(e.pubkey)).map((e) => e.pubkey),
    ),
  ]
  if (!silent.length) return null
  const assumed = silent.map((pubkey, i) => ({
    id: String(i).padStart(64, '0'),
    sig: '',
    pubkey,
    kind: KIND_MONITOR,
    created_at: o.now,
    content: '',
    tags: [['frequency', String(ASSUMED_FREQUENCY_S)]],
  }))
  return judge([...events, ...assumed], [])
}

const historyFilters = (url: string, authors: string[], now: number): Filter[] => {
  const base = { kinds: [KIND_HISTORY], '#r': variants(url), authors, since: now - 30 * DAY } as Filter
  return [base, { ...base, '#O': TRANSITIONS } as Filter]
}

/**
 * Look a relay up: `onUpdate` gets it as soon as its reports are in, then once more with its history and the
 * operator's profile. Resolves with the last answer, or null when no monitor reported the relay.
 */
export async function lookupRelay(
  o: LookupOptions,
  onUpdate: (r: LiveRelay) => void = () => {},
): Promise<LiveRelay | null> {
  const now = o.now ?? Math.floor(Date.now() / 1000)
  const ms = o.ms ?? 8000
  const d = variants(o.url)
  const since = now - 30 * DAY
  const base = await collect(
    o.pool,
    o.relays,
    [
      { kinds: [KIND_MONITOR] },
      { kinds: [KIND_DISCOVERY], '#d': d, since },
      ...(o.monitors.length ? [{ kinds: [KIND_DISCOVERY], '#d': d, since, authors: o.monitors }] : []),
    ],
    ms,
    o.verify,
    o.signal,
  )
  if (o.signal?.aborted) return null
  const first = relayFrom(base, { ...o, now })
  if (!first) return null
  onUpdate(first)
  if (o.signal?.aborted) return null
  const authors = first.relay.observations.map((x) => x.monitor)
  const people = [...new Set([...(first.relay.operator ? [first.relay.operator] : []), ...authors])]
  const [history, profiles] = await Promise.all([
    collect(o.pool, o.relays, historyFilters(o.url, authors, now), ms, o.verify, o.signal),
    collect(
      o.pool,
      o.indexers ?? [],
      [{ kinds: [0], authors: people }],
      Math.min(ms, 4000),
      o.verify,
      o.signal,
    ),
  ])
  if (o.signal?.aborted) return null
  const full = relayFrom([...base, ...history, ...profiles], { ...o, now }) ?? first
  onUpdate(full)
  return full
}
