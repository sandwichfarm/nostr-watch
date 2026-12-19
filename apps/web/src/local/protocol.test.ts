import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { probeRelay, TIMEOUT_MS } from './protocol.ts'

class Socket {
  static instance: Socket
  readyState = 0
  frames: unknown[][] = []
  onopen?: () => void
  onmessage?: (e: { data: unknown }) => void
  onerror?: () => void
  onclose?: () => void
  close = vi.fn()
  constructor(readonly url: string) {
    Socket.instance = this
  }
  send(frame: string) {
    this.frames.push(JSON.parse(frame))
  }
  open() {
    this.readyState = 1
    this.onopen?.()
  }
  receive(...args: unknown[]) {
    this.onmessage?.({ data: JSON.stringify(args) })
  }
}

function start() {
  const result = probeRelay('wss://RELAY.example:443/', Socket as unknown as typeof WebSocket)
  const socket = Socket.instance
  vi.advanceTimersByTime(42)
  socket.open()
  const [req, count] = socket.frames
  return { socket, result, sub: req![1], count: count![1] }
}

describe('worker protocol', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('measures the handshake and first reply separately, with a read-only hourly count', async () => {
    const { socket, result, sub, count } = start()
    expect(socket.url).toBe('wss://relay.example')
    expect(socket.frames).toEqual([
      ['REQ', sub, { kinds: [1], limit: 1 }],
      ['COUNT', count, { since: Math.floor(Date.now() / 1000) - 3600 }],
    ])
    socket.receive('AUTH', 'challenge')
    socket.receive('EVENT', 'other', { id: 'abc' })
    socket.receive('COUNT', count, { count: 75 })
    vi.advanceTimersByTime(15)
    socket.receive('EOSE', sub)
    await expect(result).resolves.toMatchObject({
      url: socket.url,
      open: 42,
      read: 15,
      events: 75,
      outcome: 'online',
    })
    expect(socket.frames.slice(2)).toEqual([['CLOSE', sub]])
    expect(socket.close).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('releases a handshake slot as soon as a socket opens, before the read completes', async () => {
    const opened = vi.fn()
    const result = probeRelay('wss://relay.example', Socket as unknown as typeof WebSocket, opened)
    const socket = Socket.instance
    expect(opened).not.toHaveBeenCalled()
    socket.open()
    expect(opened).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(100)
    socket.receive('EOSE', socket.frames[0]![1])
    socket.receive('CLOSED', socket.frames[1]![1])
    await expect(result).resolves.toMatchObject({ outcome: 'online', read: 100 })
    expect(opened).toHaveBeenCalledOnce()
  })

  it('does not wait for an unsupported count or record malformed replies', async () => {
    const { socket, result, sub, count } = start()
    socket.onmessage?.({ data: 'not JSON' })
    socket.onmessage?.({ data: '{}' })
    socket.receive('COUNT', count, { count: -999 })
    socket.receive('EVENT', sub, { id: 'a'.repeat(64) })
    vi.advanceTimersByTime(401)
    await expect(result).resolves.toMatchObject({ outcome: 'online', events: null })
    expect(socket.close).toHaveBeenCalledOnce()
  })

  it('handles a rejected subscription without answering a challenge', async () => {
    const { socket, result, sub } = start()
    socket.receive('AUTH', 'challenge')
    socket.receive('CLOSED', sub, 'auth-required: challenge')
    await expect(result).resolves.toMatchObject({ outcome: 'restricted', read: null })
    expect(socket.frames.map((f) => f[0])).toEqual(['REQ', 'COUNT', 'CLOSE'])
  })

  it('closes a slow connection and bounds unexpected traffic', async () => {
    const slow = start()
    vi.advanceTimersByTime(TIMEOUT_MS)
    await expect(slow.result).resolves.toMatchObject({ outcome: 'timeout' })
    const flooded = start()
    for (let i = 0; i < 30; i++) flooded.socket.receive('NOTICE', 'ignored')
    await expect(flooded.result).resolves.toMatchObject({ outcome: 'failed' })
    const giant = start()
    giant.socket.onmessage?.({ data: ' '.repeat(129 * 1024) })
    await expect(giant.result).resolves.toMatchObject({ outcome: 'failed' })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('fails safely before connection, on a socket error or after a successful reply', async () => {
    const unavailable = class {
      constructor() {
        throw new Error()
      }
    } as unknown as typeof WebSocket
    await expect(probeRelay('wss://localhost', unavailable)).rejects.toThrow(/Unsupported/)
    await expect(probeRelay('wss://public.example', unavailable)).resolves.toMatchObject({
      outcome: 'failed',
    })
    const refused = start()
    refused.socket.onerror?.()
    await expect(refused.result).resolves.toMatchObject({ outcome: 'failed' })
    const answered = start()
    answered.socket.receive('EOSE', answered.sub)
    answered.socket.onclose?.()
    await expect(answered.result).resolves.toMatchObject({ outcome: 'online' })
    expect(vi.getTimerCount()).toBe(0)
  })
})
