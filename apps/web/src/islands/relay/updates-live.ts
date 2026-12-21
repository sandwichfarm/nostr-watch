// A relay's updates, live (layouts/relay-updates.ts): the checks that saw it change, asked of the NIP-66 relays once
// until each has answered, then kept open so an update shows as soon as its monitor publishes it. Every signature is
// checked. Nothing here throws: relays that don't answer leave the list as it is.
import { verifyEvent, type NostrEvent } from 'applesauce-core/helpers'
import { collectOnce, type LivePool } from '../tables/monitors-live.ts'
import { dVariants } from './checks-model.ts'
import { updatesFilter } from '../../layouts/relay-updates.ts'

/** Live events arrive together: they are handed on once. */
export const SETTLE_MS = 150

export function startUpdatesLive(
  pool: LivePool,
  relays: string[],
  url: string,
  authors: string[],
  /** every event so far; `done` once the stored ones are in */
  on: (events: NostrEvent[], done: boolean) => void,
  now: () => number = () => Math.floor(Date.now() / 1000),
  ms = 8000,
): () => void {
  const filter = { ...updatesFilter(dVariants(url)), ...(authors.length ? { authors } : {}) }
  const events = new Map<string, NostrEvent>()
  let stopped = false
  let sub: { unsubscribe(): void } | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  const since = now()
  void collectOnce(pool, relays, [filter], ms).then(({ events: got }) => {
    if (stopped) return
    for (const e of got) events.set(e.id, e)
    on([...events.values()], true)
    try {
      const { limit: _, ...rest } = filter
      sub = pool.subscription(relays, { ...rest, since }).subscribe({
        next: (e) => {
          if (events.has(e.id) || !verifyEvent(e)) return
          events.set(e.id, e)
          timer ??= setTimeout(() => {
            timer = undefined
            if (!stopped) on([...events.values()], true)
          }, SETTLE_MS)
        },
        error: () => {},
      })
    } catch {
      /* no live updates; the stored ones stay */
    }
  })
  return () => {
    stopped = true
    sub?.unsubscribe()
    clearTimeout(timer)
  }
}
