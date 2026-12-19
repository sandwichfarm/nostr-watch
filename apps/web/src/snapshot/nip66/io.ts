import { RelayPool, SyncDirection } from 'applesauce-relay'
import type { RawEvent } from '../schema.ts'

/** A NIP-01 filter, as far as the snapshot uses one. */
export type Filter = {
  ids?: string[]
  kinds?: number[]
  authors?: string[]
  since?: number
  until?: number
  limit?: number
} & { [tag: `#${string}`]: string[] | undefined }

export interface ReqResult {
  events: RawEvent[]
  /** the relay answered EOSE (false: timed out, closed or failed) */
  eose: boolean
  error?: string
}

export interface SyncResult {
  events: RawEvent[]
  /** the NIP-77 reconciliation ran to its terminal round and every missing id was requested */
  complete: boolean
  /** the relay doesn't offer NIP-77 (NIP-11 says so, or NEG-ERR) */
  unsupported?: boolean
  error?: string
}

/** The network as the snapshot fetch sees it: injectable, so the fetch logic is tested without sockets. */
export interface RelayIo {
  req(url: string, filter: Filter, timeoutMs: number): Promise<ReqResult>
  /** NIP-77 RECEIVE sync of `filter` against what we already `have`. */
  sync(url: string, filter: Filter, have: RawEvent[], timeoutMs: number): Promise<SyncResult>
  close(): void
}

const toRaw = (e: RawEvent): RawEvent => ({
  id: e.id,
  pubkey: e.pubkey,
  created_at: e.created_at,
  kind: e.kind,
  tags: e.tags,
  content: e.content,
  sig: e.sig,
})

const message = (err: unknown) => (err instanceof Error ? err.message : String(err))

/**
 * applesauce-relay implementation.
 * - req: `relay.request(filter)`, which completes on EOSE; a timer bounds it. A relay that sends nothing for `idleMs`
 *   is given up on, and one that never sent anything at all is skipped from then on: every stage waits for its slowest
 *   relay, so one that accepts the connection and stays silent would otherwise use up the whole build's time.
 * - sync: `relay.sync(have, filter, RECEIVE)` (NIP-77, then REQ {ids} batches for the missing ids). An abort via
 *   `signal` *completes* that observable instead of erroring it, so the timeout is tracked here and reported as
 *   incomplete (findings §7).
 */
export function applesauceIo(pool: RelayPool = new RelayPool(), idleMs = 20_000): RelayIo {
  const answered = new Set<string>()
  const silent = new Set<string>()
  return {
    req(url, filter, timeoutMs) {
      if (silent.has(url) && !answered.has(url))
        return Promise.resolve({ events: [], eose: false, error: 'skipped: it never answered' })
      return new Promise((resolve) => {
        const events: RawEvent[] = []
        let done = false
        const finish = (eose: boolean, error?: string) => {
          if (done) return
          done = true
          clearTimeout(timer)
          clearTimeout(idle)
          if (eose) answered.add(url)
          sub.unsubscribe()
          resolve({ events, eose, ...(error ? { error } : {}) })
        }
        const timer = setTimeout(() => finish(false, `timeout after ${timeoutMs} ms`), timeoutMs)
        const giveUp = () => {
          if (!answered.has(url)) silent.add(url)
          finish(false, `timeout: nothing received for ${idleMs} ms`)
        }
        let idle = setTimeout(giveUp, idleMs)
        const sub = pool
          .relay(url)
          .request(filter as never, { timeout: timeoutMs + 1000, reconnect: 1 })
          .subscribe({
            next: (e) => {
              events.push(toRaw(e as RawEvent))
              answered.add(url)
              clearTimeout(idle)
              if (!done) idle = setTimeout(giveUp, idleMs)
            },
            error: (err) => finish(false, message(err)),
            complete: () => finish(true),
          })
        if (done) sub.unsubscribe()
      })
    },
    sync(url, filter, have, timeoutMs) {
      return new Promise((resolve) => {
        const events: RawEvent[] = []
        const ac = new AbortController()
        let timedOut = false
        let done = false
        const finish = (r: Omit<SyncResult, 'events'>) => {
          if (done) return
          done = true
          clearTimeout(timer)
          resolve({ events, ...r })
        }
        const timer = setTimeout(() => {
          timedOut = true
          ac.abort()
          finish({ complete: false, error: `timeout after ${timeoutMs} ms` })
        }, timeoutMs)
        pool
          .relay(url)
          .sync(have as never, filter as never, SyncDirection.RECEIVE, { signal: ac.signal })
          .subscribe({
            next: (m) => {
              if (m.type === 'received') events.push(toRaw(m.event as RawEvent))
            },
            error: (err) => {
              const msg = message(err)
              finish({
                complete: false,
                unsupported: /does not support NIP-77|NEG-ERR|negentropy|unsupported|unknown/i.test(msg),
                error: msg,
              })
            },
            complete: () => finish({ complete: !timedOut }),
          })
      })
    },
    close() {
      for (const relay of pool.relays.values()) relay.close()
    },
  }
}
