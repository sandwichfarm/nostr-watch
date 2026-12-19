import type { RawEvent } from '../schema.ts'
import type { Filter, RelayIo } from './io.ts'

export interface CollectOptions {
  /** per-relay budget for the whole collection (sync, or every page), ms */
  timeoutMs: number
  /** REQ page size; relays may clamp it lower, which the pager tolerates */
  pageSize?: number
  /** hard cap on pages per relay (a guard against a relay that never stops) */
  maxPages?: number
  /** skip NIP-77 (a relay already known not to offer it) */
  noSync?: boolean
  /** events we already hold for this filter, so a NIP-77 sync only transfers what we lack */
  have?: RawEvent[]
  /** ms clock for the budget (tests) */
  now?: () => number
  /** the first page's `until` (unix s); default the clock + 10 minutes (clock skew) */
  untilS?: number
}

export interface CollectResult {
  events: RawEvent[]
  method: 'nip77' | 'req'
  /** every page reached EOSE, or the sync ran to its end */
  complete: boolean
  /** true when NIP-77 was refused, so later passes on this relay can skip straight to REQ */
  noNip77: boolean
  notes: string[]
}

/**
 * Pages a REQ backwards with an inclusive `until` cursor, deduplicating by id.
 * - Stops on a page that brings **no new ids**, never on a short page: relays clamp `limit` to their own max.
 * - The cursor stays inclusive (no `- 1`), so a second holding more events than one page is not skipped.
 *   If a page made no progress and was all one second, that second is split by author and fetched again.
 */
export async function pageReq(
  io: RelayIo,
  url: string,
  filter: Filter,
  opts: CollectOptions,
): Promise<{ events: RawEvent[]; complete: boolean; notes: string[] }> {
  const pageSize = opts.pageSize ?? 500
  const maxPages = opts.maxPages ?? 2000
  const now = opts.now ?? (() => Date.now())
  const deadline = now() + opts.timeoutMs
  const seen = new Map<string, RawEvent>()
  const notes: string[] = []
  let until = filter.until ?? opts.untilS ?? Math.floor(now() / 1000) + 600
  let complete = true
  for (let page = 0; ; page++) {
    if (page >= maxPages) {
      notes.push(`${url}: stopped after ${maxPages} pages`)
      complete = false
      break
    }
    const left = deadline - now()
    if (left <= 0) {
      notes.push(`${url}: paging budget spent`)
      complete = false
      break
    }
    const r = await io.req(url, { ...filter, until, limit: pageSize }, left)
    if (!r.eose) {
      complete = false
      notes.push(`${url}: REQ ${r.error ?? 'did not finish'}`)
    }
    let fresh = 0
    let oldest = until
    for (const e of r.events) {
      if (!seen.has(e.id)) {
        seen.set(e.id, e)
        fresh++
      }
      if (e.created_at < oldest) oldest = e.created_at
    }
    if (!r.eose) break
    if (fresh === 0) {
      // all one second and no progress: a burst larger than the relay's page. Split it by author.
      const stuck = r.events.length > 0 && r.events.every((e) => e.created_at === until)
      if (stuck && filter.authors?.length) {
        for (const a of filter.authors) {
          const rest = await io.req(
            url,
            { ...filter, authors: [a], since: until, until },
            Math.max(1, deadline - now()),
          )
          for (const e of rest.events) seen.set(e.id, e)
          if (rest.events.length >= r.events.length)
            notes.push(`${url}: ${a.slice(0, 8)} has a full page at ${until}; some may be unreachable by REQ`)
        }
        until -= 1
        continue
      }
      if (stuck)
        notes.push(`${url}: more than one page of events at ${until}; the rest are unreachable by REQ`)
      break
    }
    if (filter.since !== undefined && oldest <= filter.since) break
    until = oldest
  }
  return { events: [...seen.values()], complete, notes }
}

/**
 * One relay, one filter: NIP-77 first (`Relay.sync`, ids only, then REQ {ids} for what we lack), falling back
 * to REQ paging when the relay doesn't offer NIP-77, refuses it, or the sync doesn't finish in time.
 */
export async function collect(
  io: RelayIo,
  url: string,
  filter: Filter,
  opts: CollectOptions,
): Promise<CollectResult> {
  const notes: string[] = []
  let noNip77 = Boolean(opts.noSync)
  if (!opts.noSync) {
    const s = await io.sync(url, filter, opts.have ?? [], opts.timeoutMs)
    if (s.complete) return { events: s.events, method: 'nip77', complete: true, noNip77: false, notes }
    noNip77 = Boolean(s.unsupported)
    if (!s.unsupported) notes.push(`${url}: NIP-77 ${s.error ?? 'incomplete'}; paging with REQ`)
    // a partial sync still transferred real events: keep them, and let paging fill in the rest
    const paged = await pageReq(io, url, filter, opts)
    const byId = new Map(s.events.map((e) => [e.id, e]))
    for (const e of paged.events) byId.set(e.id, e)
    return {
      events: [...byId.values()],
      method: 'req',
      complete: paged.complete,
      noNip77,
      notes: [...notes, ...paged.notes],
    }
  }
  const paged = await pageReq(io, url, filter, opts)
  return { events: paged.events, method: 'req', complete: paged.complete, noNip77, notes: paged.notes }
}

/** Runs `fn` over `items` with at most `n` in flight; results keep input order. */
export async function pooled<T, R>(items: readonly T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i]!)
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, items.length)) }, worker))
  return out
}
