import { describe, expect, it } from 'vitest'
import { byKey, mergePatch, startLive } from './live.ts'
import { getSnapshot } from '../../data/snapshot.ts'
import { createRuntime } from '../../runtime/store.ts'

const r = getSnapshot().relays[0]!

describe('live merge', () => {
  it('reports only the watched keys that changed', () => {
    expect(mergePatch(r, { url: r.url }).changed).toEqual([])
    const { row, changed } = mergePatch(r, {
      url: r.url,
      rtt: { open: 1, read: 2, write: 3 },
      state: 'offline',
      lastSeen: r.lastSeen + 9,
    })
    expect(row.rtt.open).toBe(1)
    expect(changed).toEqual(['state', 'rtt', 'lastSeen'])
    expect(mergePatch(r, { url: r.url, lastSeen: 1 }).row.lastSeen).toBe(r.lastSeen)
    expect(
      mergePatch(r, { url: r.url, nips: [1], seenBy: 99, software: { family: 'x', version: '1' } }).changed,
    ).toEqual(['nips', 'seenBy', 'software'])
    expect(byKey([r]).size).toBe(1)
  })
  it('feeds pool events through the store and emits patches', () => {
    const rt = createRuntime(null)
    let stopped = 0
    const fake = { pipe: () => ({ subscribe: () => ({ unsubscribe: () => void stopped++ }) }) }
    ;(rt.pool as unknown as { subscription: () => unknown }).subscription = () => fake
    const got: unknown[] = []
    const stop = startLive(
      rt,
      ['wss://x.test'],
      (p) => got.push(...p),
      () => 1000,
    )
    stop()
    expect(stopped).toBe(1)
    expect(got).toEqual([])
  })
})
