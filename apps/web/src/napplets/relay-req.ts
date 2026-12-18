// One NIP-01 request to one relay: connect, REQ, collect until EOSE, close. The slot shell needs nothing more, and
// importing the relay pool into it would split code out of every page's first load (scripts/budget.mjs).
// Events come back unchecked: the caller verifies them.
import type { NostrEvent } from 'applesauce-core/helpers/event'

const isEvent = (e: unknown): e is NostrEvent => {
  const x = e as Partial<NostrEvent> | null
  return (
    !!x &&
    typeof x === 'object' &&
    [x.id, x.pubkey, x.sig, x.content].every((v) => typeof v === 'string') &&
    Number.isInteger(x.kind) &&
    Number.isInteger(x.created_at) &&
    Array.isArray(x.tags)
  )
}

/** Never rejects: a relay that fails, closes the request or runs out of time gives what it sent, with `eose: false`. */
export function requestOnce(
  relay: string,
  filter: { kinds: number[]; authors: string[] },
  timeoutMs: number,
): Promise<{ events: NostrEvent[]; eose: boolean }> {
  return new Promise((resolve) => {
    const events: NostrEvent[] = []
    // a relay has at most one kind 0 per author to send; one that sends far more is cut off
    const limit = filter.authors.length * 4
    let ws: WebSocket | null = null
    const finish = (eose: boolean) => {
      clearTimeout(timer)
      resolve({ events, eose })
      ws?.close()
    }
    const timer = setTimeout(() => finish(false), timeoutMs)
    try {
      ws = new WebSocket(relay)
    } catch {
      return finish(false)
    }
    ws.onopen = () => ws!.send(JSON.stringify(['REQ', 'profiles', filter]))
    ws.onerror = ws.onclose = () => finish(false)
    ws.onmessage = ({ data }) => {
      let m: unknown
      try {
        m = JSON.parse(String(data))
      } catch {
        return
      }
      if (!Array.isArray(m) || m[1] !== 'profiles') return
      if (m[0] === 'EVENT' && isEvent(m[2])) {
        events.push(m[2])
        if (events.length >= limit) finish(true)
      } else if (m[0] === 'EOSE') finish(true)
      else if (m[0] === 'CLOSED') finish(false)
    }
  })
}
