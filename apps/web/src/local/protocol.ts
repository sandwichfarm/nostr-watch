import { probeTarget } from './targets.ts'

export const TIMEOUT_MS = 6500
export type Outcome = 'online' | 'restricted' | 'timeout' | 'failed'
export type Probe = {
  url: string
  at: number
  outcome: Outcome
  open: number | null
  read: number | null
  events: number | null
}

export const reachable = (p: Probe) => p.outcome === 'online' || p.outcome === 'restricted'

/**
 * A small read-only NIP-01 round trip and optional NIP-45 count. No signer, stored events,
 * user filters or authentication here. A relay can be reachable but require authentication.
 */
export async function probeRelay(input: string, Socket = WebSocket, onOpen?: () => void): Promise<Probe> {
  const target = probeTarget(input)
  if (!target) throw new Error('Unsupported relay address')
  const url = target
  return new Promise((resolve) => {
    const start = performance.now()
    let socket: WebSocket
    let open: number | null = null
    let read: number | null = null
    let events: number | null = null
    let finished = false
    let messages = 0
    let countDone = false
    let grace: ReturnType<typeof setTimeout> | undefined
    const deadline = setTimeout(() => finish(read !== null ? 'online' : 'timeout'), TIMEOUT_MS)
    const id = crypto.getRandomValues(new Uint32Array(2)).join('-')
    const countId = id + '-n'
    const elapsed = () => Math.round(performance.now() - start)
    function finish(outcome: Outcome) {
      if (finished) return
      finished = true
      clearTimeout(deadline)
      clearTimeout(grace)
      if (socket) {
        socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null
        try {
          if (socket.readyState === 1) socket.send(JSON.stringify(['CLOSE', id]))
        } catch {
          /* already closed */
        }
        socket.close()
      }
      resolve({ url, at: Date.now(), outcome, open, read, events })
    }
    try {
      socket = new Socket(url)
    } catch {
      return finish('failed')
    }
    socket.onopen = () => {
      open = elapsed()
      onOpen?.()
      try {
        socket.send(JSON.stringify(['REQ', id, { kinds: [1], limit: 1 }]))
        socket.send(JSON.stringify(['COUNT', countId, { since: Math.floor(Date.now() / 1000) - 3600 }]))
      } catch {
        finish('failed')
      }
    }
    socket.onmessage = ({ data }) => {
      if (++messages > 24 || typeof data !== 'string' || data.length > 128 * 1024)
        return finish(read === null ? 'failed' : 'online')
      let frame
      try {
        frame = JSON.parse(data)
      } catch {
        return
      }
      if (!Array.isArray(frame) || open === null) return
      const [type, sub, body] = frame
      if (sub === id) {
        if (type === 'CLOSED') return finish('restricted')
        if (
          type === 'EOSE' ||
          (type === 'EVENT' && typeof body?.id === 'string' && /^[0-9a-f]{64}$/.test(body.id))
        ) {
          read ??= Math.max(0, elapsed() - open)
          grace ??= setTimeout(() => finish('online'), 400)
        }
      } else if (sub === countId) {
        if (type === 'COUNT' && Number.isSafeInteger(body?.count) && body.count >= 0) {
          events = body.count
          countDone = true
        } else if (type === 'CLOSED') countDone = true
      } else if (type === 'AUTH' && typeof sub === 'string' && read === null) {
        // A challenge alone does not mean reading is restricted. Wait for the REQ response.
        return
      }
      if (read !== null && countDone) finish('online')
    }
    socket.onerror = socket.onclose = () => finish(read !== null ? 'online' : 'failed')
  })
}
