import { describe, expect, it, vi } from 'vitest'

vi.mock('applesauce-core/helpers/event', async (orig) => ({
  ...(await orig<object>()),
  verifyEvent: (e: { id?: string }) => e.id !== 'bad',
}))
import {
  checksFrom30166,
  dVariants,
  fallbackVitals,
  lookupChecks,
  mergeChecks,
  parseChecks,
  relaysOf,
  sortChecks,
  startChecksLive,
  type CheckRow,
} from './checks-model'
import { testRelayOverride, TEST_OVERRIDES } from './test-overrides'

const A = 'a'.repeat(64)
const B = 'b'.repeat(64)
const C = 'c'.repeat(64)
const row = (monitor: string, open: number | null, at = 100): CheckRow => ({
  monitor,
  name: monitor.slice(0, 4),
  href: '',
  open,
  read: 1,
  write: 2,
  at,
})
const ev = (pubkey: string, d: string, at: number, open = '50', kind = 30166) => ({
  id: String(at),
  sig: '',
  pubkey,
  kind,
  created_at: at,
  content: '',
  tags: [
    ['d', d],
    ['rtt-open', open],
    ['rtt-read', '7'],
    ['rtt-write', 'x'],
  ],
})

describe('checks model (M8.1)', () => {
  it('parses build-time rows defensively', () => {
    expect(parseChecks(undefined)).toEqual([])
    expect(parseChecks('nope')).toEqual([])
    expect(parseChecks('{}')).toEqual([])
    const rows = parseChecks(
      JSON.stringify([
        { monitor: A, name: 'ams', href: '/monitors/npub1abc/', open: 10, read: -1, write: 'x', at: 5 },
        { monitor: B, href: 'javascript:alert(1)', at: 6 },
        { monitor: 'zz', at: 1 },
        { monitor: C, at: 1.5 },
        null,
      ]),
    )
    expect(rows).toEqual([
      { monitor: A, name: 'ams', href: '/monitors/npub1abc/', open: 10, read: null, write: null, at: 5 },
      { monitor: B, name: B.slice(0, 12), href: '', open: null, read: null, write: null, at: 6 },
    ])
  })
  it('derives the newest report per monitor for this relay only', () => {
    const live = checksFrom30166(
      [
        ev(A, 'wss://r.example', 10, '40'),
        ev(A, 'wss://r.example/', 20, '30'),
        ev(A, 'wss://R.example/', 15, '99'),
        ev(B, 'wss://other.example/', 30),
        ev(C, 'wss://r.example/', 30, '1', 10166),
        { ...ev('bad', 'wss://r.example/', 30) },
        { ...ev(C, '', 30), tags: [] },
      ] as never,
      'wss://r.example/',
    )
    expect([...live.keys()]).toEqual([A])
    expect(live.get(A)).toEqual({ open: 30, read: 7, write: null, at: 20 })
    expect(dVariants('wss://r.example/')).toEqual(['wss://r.example/', 'wss://r.example'])
  })
  it('merges newer values, appends new monitors and reports changed fields', () => {
    const rows = [row(A, 10), row(B, 20)]
    const live = new Map([
      [A, { open: 11, read: 1, write: 2, at: 101 }],
      [B, { open: 99, read: 1, write: 2, at: 50 }], // older: ignored
      [C, { open: 5, read: null, write: null, at: 200 }],
    ])
    const { rows: next, changed } = mergeChecks(rows, live, (m) => ({ name: m.slice(0, 2), href: '/x/' }))
    expect(next.map((r) => [r.monitor, r.open])).toEqual([
      [A, 11],
      [B, 20],
      [C, 5],
    ])
    expect(changed.get(A)).toEqual(['open', 'at'])
    expect(changed.has(B)).toBe(false)
    expect(changed.get(C)).toEqual(['open', 'read', 'write', 'at'])
    const same = mergeChecks(next, new Map([[A, { open: 11, read: 1, write: 2, at: 101 }]]), () => ({
      name: '',
      href: '',
    }))
    expect(same.changed.size).toBe(0)
    const full = Array.from({ length: 64 }, (_, i) => row(i.toString(16).padStart(64, '0'), 1))
    expect(mergeChecks(full, new Map([[C, live.get(C)!]]), () => ({ name: '', href: '' })).rows).toHaveLength(
      64,
    )
  })
  it('sorts with nulls last and a stable monitor tie-break', () => {
    const rows = [row(B, null), row(C, 5), row(A, 5), row('d'.repeat(64), 1)]
    expect(sortChecks(rows, 'open').map((r) => r.monitor[0])).toEqual(['d', 'a', 'c', 'b'])
    expect(sortChecks(rows, 'open', true).map((r) => r.monitor[0])).toEqual(['a', 'c', 'd', 'b'])
    expect(sortChecks(rows, 'monitor').map((r) => r.monitor[0])).toEqual(['a', 'b', 'c', 'd'])
    expect(sortChecks([row(A, 1), row(A, 1)], 'open')).toHaveLength(2)
  })
  it('accepts only wss live relays, max 8', () => {
    expect(relaysOf(undefined)).toEqual([])
    expect(relaysOf('wss://a.example, ws://b.example,https://c,wss://d.example/')).toEqual([
      'wss://a.example',
      'wss://d.example/',
    ])
  })
  it('feeds rows straight from the subscription, signals ready once subscribed, keeps the store fed and unsubscribes', async () => {
    const unsub = vi.fn()
    let sink: { next: (m: unknown) => void } = { next: () => {} }
    const add = vi.fn()
    const rt = {
      pool: {
        subscription: vi.fn(() => ({ subscribe: (s: typeof sink) => ((sink = s), { unsubscribe: unsub }) })),
      },
      eventStore: { add },
    }
    const on = vi.fn()
    const ready = vi.fn()
    const stop = startChecksLive(rt as never, ['wss://m.example'], 'wss://r.example/', on, () => 7, ready)
    expect(rt.pool.subscription).toHaveBeenCalledWith(['wss://m.example'], {
      kinds: [30166],
      '#d': ['wss://r.example/', 'wss://r.example'],
      since: 7,
    })
    expect(ready).toHaveBeenCalledTimes(1)
    expect(on).not.toHaveBeenCalled()
    sink.next({ ...ev(A, 'wss://r.example/', 9), id: 'bad' }) // fails verification: ignored
    expect(on).not.toHaveBeenCalled()
    const good = { ...ev(A, 'wss://r.example/', 9), id: 'good' }
    sink.next(good)
    sink.next(good) // duplicate: ignored
    expect(on).toHaveBeenCalledTimes(1)
    expect(on.mock.calls[0][0].get(A).open).toBe(50)
    sink.next({ ...ev(A, 'wss://r.example/', 9), kind: 1, id: 'k1' }) // wrong kind: ignored
    expect(on).toHaveBeenCalledTimes(1)
    await Promise.resolve()
    await Promise.resolve()
    expect(add).toHaveBeenCalledWith(good)
    stop()
    expect(unsub).toHaveBeenCalledTimes(1)
  })
})

describe('fallback lookup', () => {
  const pool = (events: unknown[], how: 'complete' | 'error' | 'hang' | 'throw') => {
    const unsubscribe = vi.fn()
    return {
      unsubscribe,
      rt: {
        pool: {
          request: vi.fn(() => {
            if (how === 'throw') throw new Error('no pool')
            return {
              subscribe: (s: {
                next: (e: unknown) => void
                complete: () => void
                error: (e: unknown) => void
              }) => {
                for (const e of events) s.next(e)
                if (how === 'complete') s.complete()
                if (how === 'error') s.error(new Error('x'))
                return { unsubscribe }
              },
            }
          }),
        },
      },
    }
  }

  it("collects until EOSE and counts the newest report's NIPs", async () => {
    const newer = {
      ...ev(A, 'wss://r.example/', 20),
      id: 'n',
      tags: [...ev(A, 'wss://r.example/', 20).tags, ['N', '1'], ['N', '11'], ['N', '11'], ['N', 'x']],
    }
    const { rt, unsubscribe } = pool(
      [
        { ...ev(B, 'wss://r.example/', 10), id: 'o' },
        newer,
        { ...newer },
        { ...newer, id: 'bad' },
        { ...ev(C, 'wss://r.example/', 30), id: 'k', kind: 1 },
      ],
      'complete',
    )
    const got = await lookupChecks(rt as never, ['wss://m.example'], 'wss://r.example/')
    expect(rt.pool.request).toHaveBeenCalledWith(['wss://m.example'], {
      kinds: [30166],
      '#d': ['wss://r.example/', 'wss://r.example'],
      since: expect.any(Number),
      limit: 50,
    })
    expect([...got.checks.keys()].sort()).toEqual([A, B])
    expect(got.nips).toBe(2)
    expect(unsubscribe).toHaveBeenCalled()
  })

  it('settles on errors, a thrown pool, and the timeout', async () => {
    expect((await lookupChecks(pool([], 'error').rt as never, [], 'wss://r.example/')).checks.size).toBe(0)
    expect((await lookupChecks(pool([], 'throw').rt as never, [], 'wss://r.example/')).nips).toBe(0)
    vi.useFakeTimers()
    const p = lookupChecks(pool([], 'hang').rt as never, [], 'wss://r.example/', 50)
    vi.advanceTimersByTime(60)
    expect((await p).checks.size).toBe(0)
    vi.useRealTimers()
  })

  it("reduces live checks to the fallback's vitals", () => {
    expect(fallbackVitals(new Map(), 0)).toBeNull()
    const live = checksFrom30166(
      [
        { ...ev(A, 'wss://r.example/', 1000, '30'), id: '1' },
        { ...ev(B, 'wss://r.example/', 900, '90'), id: '2' },
      ],
      'wss://r.example/',
    )
    expect(fallbackVitals(live, 1000 + 60)).toMatchObject({
      state: 'online',
      open: 90,
      read: 7,
      monitors: 2,
      last: 1000,
    })
    expect(fallbackVitals(live, 1000 + 5 * 3600)!.state).toBe('stale')
    expect(fallbackVitals(live, 1000 + 48 * 3600)!.state).toBe('offline')
    const silent = new Map([[A, { ...row(A, null), read: null }]])
    expect(fallbackVitals(silent, 100)).toMatchObject({ open: null, read: null })
  })
})

describe('test overrides', () => {
  it('only loopback ws relays, and only when enabled', () => {
    expect(TEST_OVERRIDES).toBe(true) // vitest runs in dev mode
    expect(testRelayOverride('?nw-test-relay=ws://127.0.0.1:4555', true)).toEqual(['ws://127.0.0.1:4555'])
    expect(testRelayOverride('?nw-test-relay=ws://127.0.0.1:4555', false)).toBeNull()
    expect(testRelayOverride('?nw-test-relay=wss://evil.example', true)).toBeNull()
    expect(testRelayOverride('?nw-test-relay=ws://localhost:1', true)).toBeNull()
    expect(testRelayOverride('', true)).toBeNull()
  })
})
