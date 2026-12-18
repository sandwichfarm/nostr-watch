import { describe, expect, it, vi } from 'vitest'
import type { NostrEvent } from 'applesauce-core/helpers'
import { collect, lookupRelay, relayFrom, type LookupPool } from './relay-lookup.ts'

const NOW = 1_800_000_000
const URL_ = 'wss://r.example/'
const A = 'a'.repeat(64)
const B = 'b'.repeat(64)
let n = 0
const ev = (kind: number, pubkey: string, tags: string[][], at = NOW - 60, content = ''): NostrEvent =>
  ({ id: String(++n).padStart(64, '0'), sig: '', pubkey, kind, created_at: at, content, tags }) as NostrEvent
const report = (pk: string, tags: string[][], at?: number) => ev(30166, pk, [['d', URL_], ...tags], at)
const announce = (pk: string) => ev(10166, pk, [['frequency', '3600']])
const opts = { url: URL_, monitors: [A], multiplier: 2, now: NOW }

/** Answers each request with the events its filters ask for. */
const pool = (events: NostrEvent[], complete = true) => {
  const request = vi.fn((_: string[], f: unknown) => ({
    subscribe: (o: { next: (e: NostrEvent) => void; complete: () => void }) => {
      const kinds = (f as { kinds: number[] }[]).flatMap((x) => x.kinds)
      for (const e of events) if (kinds.includes(e.kind)) o.next(e)
      if (complete) o.complete()
      return { unsubscribe: () => {} }
    },
  }))
  return { request } as unknown as LookupPool & { request: typeof request }
}

describe('relayFrom', () => {
  it("prefers the visitor's monitors, so another monitor's stale zero is no reading", () => {
    const events = [
      announce(A),
      announce(B),
      report(A, [['rtt-open', '40']]),
      report(
        B,
        [
          ['rtt-open', '9'],
          ['rtt-read', '0'],
        ],
        NOW - 20 * 86_400,
      ),
    ]
    expect(relayFrom(events, opts)!.relay.rtt).toEqual({ open: 40, read: null, write: null })
  })
  it('falls back to other announced monitors, then to ones that announce nothing', () => {
    expect(relayFrom([announce(B), report(B, [['rtt-open', '9']])], opts)!.relay.rtt.open).toBe(9)
    expect(relayFrom([report(B, [['rtt-open', '8']])], opts)!.relay.rtt.open).toBe(8)
    expect(relayFrom([announce(A)], opts)).toBeNull()
    expect(relayFrom([], opts)).toBeNull()
  })
})

describe('lookupRelay', () => {
  const beat = (h: number, ms: string) =>
    ev(
      1066,
      A,
      [
        ['r', URL_],
        ['rtt-open', ms],
      ],
      NOW - h * 3600,
    )
  it('answers with the reports first, then with history', async () => {
    const p = pool([
      announce(A),
      report(A, [['rtt-open', '40']]),
      beat(5, '30'),
      beat(3, '35'),
      beat(1, '40'),
    ])
    const seen: (number | null | undefined)[] = []
    const got = await lookupRelay(
      { ...opts, pool: p, relays: ['wss://m.example'], verify: () => true },
      (r) => seen.push(r.relay.uptime30d),
    )
    expect(seen).toHaveLength(2)
    expect(seen[0] ?? null).toBeNull()
    expect(got!.relay.uptime30d).toBeGreaterThan(0)
    expect(p.request).toHaveBeenCalledTimes(2) // no indexers given: no profile request
  })
  it('stops before opening history and profile requests if the visitor leaves after the first report', async () => {
    const p = pool([announce(A), report(A, [])])
    const controller = new AbortController()
    const options = {
      ...opts,
      pool: p,
      relays: ['wss://m.example'],
      indexers: ['wss://profiles.example'],
      verify: () => true,
      signal: controller.signal,
    }
    const update = vi.fn(() => controller.abort())
    expect(await lookupRelay(options, update)).toBeNull()
    expect(update).toHaveBeenCalledOnce()
    expect(p.request).toHaveBeenCalledOnce()
    expect(await lookupRelay(options, update)).toBeNull()
    expect(p.request).toHaveBeenCalledOnce()
  })
  it('cancels pending reads and drops partial results on a source change', async () => {
    const unsubscribe = vi.fn()
    const p: LookupPool = {
      request: () => ({
        subscribe: (o) => {
          o.next(report(A, []))
          return { unsubscribe }
        },
      }),
    }
    const controller = new AbortController()
    const update = vi.fn()
    const answer = lookupRelay(
      { ...opts, pool: p, relays: ['wss://m.example'], verify: () => true, signal: controller.signal },
      update,
    )
    controller.abort()
    expect(await answer).toBeNull()
    expect(update).not.toHaveBeenCalled()
    expect(unsubscribe).toHaveBeenCalledOnce()
  })
  it('is null when nobody reported it, and drops events that fail verification', async () => {
    const o = { ...opts, relays: ['wss://m.example'] }
    expect(await lookupRelay({ ...o, pool: pool([]), verify: () => true })).toBeNull()
    const forged = pool([announce(A), report(A, [['rtt-open', '1']])])
    expect(await lookupRelay({ ...o, pool: forged, verify: () => false })).toBeNull()
  })
})

describe('collect', () => {
  it('never hangs: a silent relay times out, and a report shortens the wait', async () => {
    vi.useFakeTimers()
    const f = [{ kinds: [30166] }]
    const silent = collect(pool([], false), ['wss://m.example'], f, 8000, () => true)
    await vi.advanceTimersByTimeAsync(8000)
    expect(await silent).toEqual([])
    const some = collect(pool([report(A, [])], false), ['wss://m.example'], f, 8000, () => true)
    await vi.advanceTimersByTimeAsync(1600)
    expect(await some).toHaveLength(1)
    vi.useRealTimers()
  })
  it('settles when the pool throws or there are no relays', async () => {
    const broken = {
      request: () => {
        throw new Error('x')
      },
    } as unknown as LookupPool
    expect(await collect(broken, ['wss://m.example'], [{ kinds: [1] }], 50, () => true)).toEqual([])
    expect(await collect(pool([]), [], [{ kinds: [1] }], 50, () => true)).toEqual([])
  })
})
