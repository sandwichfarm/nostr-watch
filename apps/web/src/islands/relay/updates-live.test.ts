import { describe, expect, it, vi } from 'vitest'
import { finalizeEvent, generateSecretKey, type NostrEvent } from 'applesauce-core/helpers'
import { SETTLE_MS, startUpdatesLive } from './updates-live.ts'
import type { LivePool } from '../tables/monitors-live.ts'

const sk = generateSecretKey()
const NOW = 1_800_000_000
const change = (at: number) =>
  finalizeEvent(
    {
      kind: 1066,
      created_at: at,
      tags: [
        ['r', 'wss://relay.example/'],
        ['C', 'version', '1', '2'],
      ],
      content: '',
    },
    sk,
  )

/** a pool whose request answers `stored` and completes, and whose subscription hands out what `push` is given */
function fakePool(stored: NostrEvent[]) {
  const filters: { how: string; f: Record<string, unknown> }[] = []
  let live: ((e: NostrEvent) => void) | undefined
  const pool: LivePool = {
    request: (_r, f) => ({
      subscribe(o) {
        filters.push({ how: 'request', f: (f as Record<string, unknown>[])[0]! })
        queueMicrotask(() => {
          for (const e of stored) o.next(e)
          o.complete?.()
        })
        return { unsubscribe() {} }
      },
    }),
    subscription: (_r, f) => ({
      subscribe(o) {
        filters.push({ how: 'subscription', f: f as Record<string, unknown> })
        live = o.next
        return { unsubscribe: () => (live = undefined) }
      },
    }),
  }
  return { pool, filters, push: (e: NostrEvent) => live?.(e) }
}

describe('startUpdatesLive', () => {
  it('reads the stored updates, then keeps listening for new ones', async () => {
    vi.useFakeTimers()
    const stored = change(NOW - 100)
    const { pool, filters, push } = fakePool([
      stored,
      { ...JSON.parse(JSON.stringify(stored)), sig: '00'.repeat(64), id: 'f'.repeat(64) },
    ])
    const seen: NostrEvent[][] = []
    const stop = startUpdatesLive(
      pool,
      ['wss://nip66.example'],
      'wss://relay.example',
      ['a'.repeat(64)],
      (e) => {
        seen.push(e)
      },
      () => NOW,
    )
    await vi.advanceTimersByTimeAsync(0)
    expect(seen).toEqual([[stored]]) // a bad signature is dropped
    expect(filters[0]).toMatchObject({
      how: 'request',
      f: {
        kinds: [1066],
        '#r': expect.arrayContaining(['wss://relay.example/', 'wss://relay.example']),
        limit: 500,
      },
    })
    expect(filters[1]!.how).toBe('subscription')
    expect(filters[1]!.f).toMatchObject({ since: NOW, authors: ['a'.repeat(64)] })
    expect(filters[1]!.f.limit).toBeUndefined()
    const next = change(NOW + 5)
    push(next)
    push(next)
    await vi.advanceTimersByTimeAsync(SETTLE_MS)
    expect(seen.at(-1)).toEqual([stored, next])
    expect(seen).toHaveLength(2)
    stop()
    vi.useRealTimers()
  })
})
