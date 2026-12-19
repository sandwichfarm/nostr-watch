// The monitors page's live NIP-66 reads, loaded on demand by MonitorsView (never in the first bundle):
// - each monitor's newest report (kind 30166), so activity is judged again in the browser with the visitor's
//   multiplier (domain/monitor-view.ts › monitorState);
// - how many relays one monitor currently reports (the `?` in the relays column, and a monitor just ticked); for a
//   monitor that is not on schedule, how many its last reports cover, whatever their age;
// - monitors announced (kind 10166) after the snapshot, so the page can add them.
// Every event's signature is checked. Nothing here throws: a relay that doesn't answer leaves the value unknown.
import { npubEncode, verifyEvent, type NostrEvent } from 'applesauce-core/helpers'
import { KIND_DISCOVERY, KIND_MONITOR } from '../../sources/nip66.ts'
import { parseFrequency, windowOf } from '../../domain/freshness.ts'

type Filter = Record<string, unknown>
type Sub = { unsubscribe(): void }
type Stream = {
  subscribe(o: { next: (e: NostrEvent) => void; error?: () => void; complete?: () => void }): Sub
}
/** What this module needs of the runtime's relay pool (runtime/store.ts). */
export type LivePool = {
  request(relays: string[], filters: Filter | Filter[]): Stream
  subscription(relays: string[], filters: Filter | Filter[]): Stream
}

const HEX = /^[0-9a-f]{64}$/

/** Events for `filters` until every relay has answered (EOSE) or `ms` passes; `complete` says which. */
export function collectOnce(
  pool: LivePool,
  relays: string[],
  filters: Filter[],
  ms = 8000,
): Promise<{ events: NostrEvent[]; complete: boolean }> {
  return new Promise((done) => {
    const events = new Map<string, NostrEvent>()
    let sub: Sub | undefined
    let settled = false
    const finish = (complete: boolean) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      sub?.unsubscribe()
      done({ events: [...events.values()], complete })
    }
    const timer = setTimeout(() => finish(false), ms)
    try {
      sub = pool.request(relays, filters).subscribe({
        next: (e) => {
          if (!events.has(e.id) && verifyEvent(e)) events.set(e.id, e)
        },
        error: () => finish(false),
        complete: () => finish(true),
      })
      if (settled) sub.unsubscribe()
    } catch {
      finish(false)
    }
  })
}

/** Each monitor's newest report time: one `limit: 1` filter per monitor, ten filters per request. */
export async function newestReports(
  pool: LivePool,
  relays: string[],
  pubkeys: readonly string[],
  ms = 8000,
): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  const keys = pubkeys.filter((p) => HEX.test(p))
  const chunks: string[][] = []
  for (let i = 0; i < keys.length; i += 10) chunks.push(keys.slice(i, i + 10))
  await Promise.all(
    chunks.map(async (chunk) => {
      const { events } = await collectOnce(
        pool,
        relays,
        chunk.map((pk) => ({ kinds: [KIND_DISCOVERY], authors: [pk], limit: 1 })),
        ms,
      )
      for (const e of events)
        if (e.kind === KIND_DISCOVERY && chunk.includes(e.pubkey))
          out.set(e.pubkey, Math.max(out.get(e.pubkey) ?? 0, e.created_at))
    }),
  )
  return out
}

/**
 * How many relays a monitor currently reports: the distinct relays (`d`) of its reports within its own frequency ×
 * the multiplier. `complete` is false when a relay didn't answer in time (the count is then a lower bound); null
 * when nothing came back from a relay that didn't answer (unknown, not zero).
 */
export async function countRelays(
  pool: LivePool,
  relays: string[],
  pubkey: string,
  frequency: number | null,
  multiplier: number,
  now: number,
  ms = 10_000,
): Promise<{ n: number; complete: boolean } | null> {
  if (!HEX.test(pubkey) || !frequency || frequency <= 0) return null
  const since = now - windowOf(frequency, multiplier)
  const { events, complete } = await collectOnce(
    pool,
    relays,
    [{ kinds: [KIND_DISCOVERY], authors: [pubkey], since }],
    ms,
  )
  const { n } = distinctRelays(events, pubkey, since)
  if (!n && !complete) return null
  return { n, complete }
}

/** The distinct relays (`d`) in `pubkey`'s reports at or after `since`, and the newest report's time. */
function distinctRelays(events: NostrEvent[], pubkey: string, since: number): { n: number; newest: number } {
  const urls = new Set<string>()
  let newest = 0
  for (const e of events) {
    if (e.kind !== KIND_DISCOVERY || e.pubkey !== pubkey || e.created_at < since) continue
    const d = e.tags.find((t) => t[0] === 'd')?.[1]
    if (!d) continue
    urls.add(d.trim().toLowerCase().replace(/\/+$/, ''))
    newest = Math.max(newest, e.created_at)
  }
  return { n: urls.size, newest }
}

/**
 * How many relays a monitor that is not on schedule reported in its last reports, whatever their age: the distinct
 * relays (`d`) of all its 30166 events (addressable, so a relay keeps one per relay reported). The freshness window
 * would count 0 for such a monitor, which reads as "reports nothing"; this count is not current, and `newest` (its
 * newest report, unix s) says how old it is. `complete` and null as for countRelays. A relay that caps how many
 * events it returns makes the count a lower bound without saying so.
 */
export async function countLatest(
  pool: LivePool,
  relays: string[],
  pubkey: string,
  ms = 10_000,
): Promise<{ n: number; complete: boolean; newest: number | null } | null> {
  if (!HEX.test(pubkey)) return null
  const { events, complete } = await collectOnce(
    pool,
    relays,
    [{ kinds: [KIND_DISCOVERY], authors: [pubkey] }],
    ms,
  )
  const { n, newest } = distinctRelays(events, pubkey, 0)
  if (!n && !complete) return null
  return { n, complete, newest: newest || null }
}

export type Announced = {
  pubkey: string
  npub: string
  frequency: number | null
  checks: string[]
  networks: string[]
  announced: number
}

/** A 10166 announcement as a row's facts. */
export function announcedOf(e: NostrEvent): Announced | null {
  if (e.kind !== KIND_MONITOR || !HEX.test(e.pubkey)) return null
  const vals = (k: string) => [
    ...new Set(e.tags.filter((t) => t[0] === k && typeof t[1] === 'string').map((t) => t[1]!.slice(0, 32))),
  ]
  const n = vals('n').slice(0, 8)
  return {
    pubkey: e.pubkey,
    npub: npubEncode(e.pubkey),
    frequency: parseFrequency(e.tags.find((t) => t[0] === 'frequency')?.[1]),
    checks: vals('c').sort().slice(0, 24),
    networks: n.length ? n.sort() : ['clearnet'],
    announced: e.created_at,
  }
}

/**
 * Announcements (10166) since `since`, kept open: `onAnnounce` is called once per monitor the page doesn't list
 * yet (`known`), with its facts. Returns the stop function.
 */
export function watchAnnouncements(
  pool: LivePool,
  relays: string[],
  since: number,
  known: (pubkey: string) => boolean,
  onAnnounce: (m: Announced) => void,
): () => void {
  const told = new Set<string>()
  let sub: Sub | undefined
  try {
    sub = pool.subscription(relays, { kinds: [KIND_MONITOR], since }).subscribe({
      next: (e) => {
        if (told.has(e.pubkey) || known(e.pubkey) || !verifyEvent(e)) return
        const m = announcedOf(e)
        if (!m) return
        told.add(m.pubkey)
        onAnnounce(m)
      },
      error: () => {},
    })
  } catch {
    /* no live announcements */
  }
  return () => sub?.unsubscribe()
}
