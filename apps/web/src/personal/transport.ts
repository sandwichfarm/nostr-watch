import type { Event } from 'nostr-tools/pure'
import { matchFilter, type Filter } from 'nostr-tools/filter'
import { queryRelays, type RequestPool } from '../sources/relay-query.ts'
import { verified } from './network.ts'

/** Read only matching signed account events. A relay disconnect never proves a list is absent. */
export async function requestEvents(
  pool: RequestPool,
  relays: string[],
  filters: Filter[],
  signal: AbortSignal,
  accept: (event: Event) => void,
  timeout = 6000,
): Promise<boolean> {
  const authors = new Set(filters.flatMap((f) => f.authors ?? []))
  const kinds = filters.flatMap((f) => f.kinds ?? [])
  if (!authors.size) return false
  const seen = new Set<string>()
  const { answered } = await queryRelays(
    pool,
    relays,
    filters,
    (e) => {
      if (!e || seen.has(e.id) || !verified(e, authors, kinds) || !filters.some((f) => matchFilter(f, e)))
        return
      seen.add(e.id)
      accept(e)
    },
    signal,
    timeout,
  )
  return answered
}
