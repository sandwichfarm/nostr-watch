import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHealthLog } from './health-log.ts'
import { watchNip66, type WatchRelay } from './nip66-watch.ts'

/** A relay whose passive streams the test drives; `error$` replays its last value like a BehaviorSubject. */
function fakeRelay(lastError: unknown = null) {
  const msg = new Set<(v: unknown) => void>()
  const err = new Set<(v: unknown) => void>()
  const relay: WatchRelay = {
    message$: { subscribe: (fn) => (msg.add(fn), { unsubscribe: () => void msg.delete(fn) }) },
    error$: {
      subscribe: (fn) => {
        err.add(fn)
        fn(lastError)
        return { unsubscribe: () => void err.delete(fn) }
      },
    },
  }
  return {
    relay,
    send: (m: unknown) => msg.forEach((f) => f(m)),
    fail: (e: unknown) => err.forEach((f) => f(e)),
    listeners: () => msg.size + err.size,
  }
}

describe('NIP-66 subscription health', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('takes each relay’s first answer as a latency sample and logs one refresh when all answered', () => {
    let t = 1000
    const log = createHealthLog(null, () => t)
    const a = fakeRelay()
    const b = fakeRelay(new Error('old')) // a replayed error from before the REQ is not this subscription's
    const relays: Record<string, ReturnType<typeof fakeRelay>> = { 'wss://a/': a, 'wss://b/': b }
    const stop = watchNip66({ relay: (u) => relays[u]!.relay }, ['wss://a/', 'wss://b/'], log, {
      clock: () => t,
    })
    t = 1120
    a.send(['EOSE', 'sub1'])
    a.send(['EOSE', 'sub1']) // a second answer is not another sample
    a.send('noise')
    expect(log.recent()).toEqual([])
    t = 1300
    b.send(['EVENT', 'sub1', {}])
    expect(log.get().sources.nip66?.lat.map(([, ms]) => ms)).toEqual([120, 300])
    expect(log.get().sources.nip66?.lastEvent).toBe(1300)
    expect(log.recent().map((e) => e.msg)).toEqual(['subscription refreshed · 2/2 relays'])
    // later reports keep "last event" current
    t = 5000
    a.send(['EVENT', 'sub1', {}])
    expect(log.get().sources.nip66?.lastEvent).toBe(5000)
    stop()
    expect(a.listeners() + b.listeners()).toBe(0)
  })

  it('counts a CLOSED or a socket error as that relay out, and logs the refresh after the timeout otherwise', () => {
    const log = createHealthLog(null, () => 0)
    const a = fakeRelay()
    const b = fakeRelay()
    const c = fakeRelay()
    const all: Record<string, ReturnType<typeof fakeRelay>> = { 'wss://a': a, 'wss://b': b, 'wss://c': c }
    watchNip66({ relay: (u) => all[u]!.relay }, Object.keys(all), log, { timeoutMs: 5000 })
    a.send(['CLOSED', 'sub1', 'auth-required'])
    b.fail(new Error('refused'))
    b.fail(new Error('again')) // already counted
    expect(log.recent().map((e) => [e.kind, e.msg])).toEqual([
      ['bad', 'a closed the subscription'],
      ['bad', 'b: connection failed'],
    ])
    vi.advanceTimersByTime(5000)
    expect(log.recent().at(-1)).toMatchObject({ kind: 'bad', msg: 'subscription refreshed · 0/3 relays' })
    c.send(['EOSE', 'x']) // after the refresh: a sample, no second refresh
    expect(log.recent().filter((e) => e.msg.startsWith('subscription'))).toHaveLength(1)
  })

  it('treats a relay the pool cannot open as out, and does nothing without relays', () => {
    const log = createHealthLog(null, () => 0)
    watchNip66(
      {
        relay: () => {
          throw new Error('bad url')
        },
      },
      ['wss://x'],
      log,
    )
    expect(log.recent().map((e) => e.msg)).toEqual(['subscription refreshed · 0/1 relays'])
    expect(watchNip66({ relay: () => fakeRelay().relay }, [], log)).toBeTypeOf('function')
    // a relay without an error stream, stopped before it answers: no refresh is logged
    const quiet = createHealthLog(null, () => 0)
    const stop = watchNip66({ relay: () => ({ message$: fakeRelay().relay.message$ }) }, ['wss://q'], quiet)
    stop()
    vi.advanceTimersByTime(10_000)
    expect(quiet.recent()).toEqual([])
  })
})
