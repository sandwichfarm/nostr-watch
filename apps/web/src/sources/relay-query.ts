import type { RelayPool } from 'applesauce-relay'
import type { NostrEvent, Filter } from 'applesauce-core/helpers'

export type RequestPool = Pick<RelayPool, 'req'>

/** Keep an empty EOSE distinct from a refused subscription or a disconnected relay. */
export function queryRelays(
  pool: RequestPool,
  relays: string[],
  filters: Filter[],
  accept: (event: NostrEvent) => void,
  signal?: AbortSignal,
  timeout = 6000,
): Promise<{ answered: boolean; reason: string }> {
  if (signal?.aborted || !relays.length)
    return Promise.resolve({ answered: false, reason: signal?.aborted ? 'aborted' : 'no relays configured' })
  return new Promise((resolve) => {
    let sub: { unsubscribe(): void } | undefined
    const settled = new Set<string>()
    let answered = false
    let done = false
    let grace: ReturnType<typeof setTimeout> | undefined
    const timer = setTimeout(() => finish('no relay answered in time'), timeout)
    const abort = () => finish('aborted')
    function finish(reason = 'subscription closed') {
      if (done) return
      done = true
      signal?.removeEventListener('abort', abort)
      clearTimeout(timer)
      clearTimeout(grace)
      sub?.unsubscribe()
      resolve({ answered: answered && !signal?.aborted, reason })
    }
    signal?.addEventListener('abort', abort, { once: true })
    try {
      sub = pool.req(relays, filters).subscribe({
        next: (message) => {
          if (done) return
          if (message.type === 'EVENT') {
            accept(message.event)
          } else if (message.type === 'EOSE' || message.type === 'CLOSED' || message.type === 'ERROR') {
            settled.add(message.from)
            if (message.type === 'EOSE') {
              answered = true
              // Allow a slower relay to supply a newer replaceable event, but do not hold up the UI indefinitely.
              grace ??= setTimeout(finish, 1500)
            }
            if (settled.size >= relays.length) finish()
          }
        },
        error: (e) => finish(e instanceof Error ? e.message : 'relay unavailable'),
        complete: () => finish(),
      })
      if (done) sub.unsubscribe()
    } catch {
      finish()
    }
  })
}
