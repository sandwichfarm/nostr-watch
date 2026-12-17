import { describe, expect, it } from 'vitest'
import { byKey, mergePatch, startLive } from './live.ts'
import { getSnapshot } from '../../data/snapshot.ts'
import { createRuntime } from '../../runtime/store.ts'
import { liveAuthors } from '../../sources/monitors.ts'
import { NOSTR_WATCH_MONITORS } from '../../config/defaults.ts'
import type { NostrEvent } from 'applesauce-core/helpers'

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

  // the /monitors/ "use" choice (preference monitors.selected) decides whose reports the live layer reads
  it('reads only the chosen monitors, else the build defaults', async () => {
    const [a, b] = NOSTR_WATCH_MONITORS as [string, string]
    expect(liveAuthors([], NOSTR_WATCH_MONITORS)).toEqual(NOSTR_WATCH_MONITORS)
    expect(liveAuthors([b, b, 'nope', 7], NOSTR_WATCH_MONITORS)).toEqual([b])
    expect(liveAuthors(undefined, [])).toEqual([])

    const rt = createRuntime(null)
    ;(rt.eventStore as unknown as { verifyEvent: () => boolean }).verifyEvent = () => true
    const asked: unknown[] = []
    const fake = { pipe: () => ({ subscribe: () => ({ unsubscribe: () => {} }) }) }
    ;(rt.pool as unknown as { subscription: (r: string[], f: unknown) => unknown }).subscription = (_, f) => (
      asked.push(f),
      fake
    )
    const got: string[] = []
    const stop = startLive(
      rt,
      ['wss://x.test'],
      (p) => got.push(...p.map((x) => x.url)),
      () => 1000,
      liveAuthors([a], NOSTR_WATCH_MONITORS),
    )
    expect(asked).toEqual([{ kinds: [30166], since: 1000, authors: [a] }])
    const report = (pubkey: string, d: string, i: number): NostrEvent => ({
      id: String(i).repeat(64).slice(0, 64),
      pubkey,
      created_at: 1001,
      kind: 30166,
      tags: [
        ['d', d],
        ['rtt-open', '100'],
      ],
      content: '',
      sig: '0'.repeat(128),
    })
    rt.eventStore.add(report(b, 'wss://other.test/', 1))
    rt.eventStore.add(report(a, 'wss://mine.test/', 2))
    await new Promise((r) => setTimeout(r, 50))
    stop()
    expect(got).toContain('wss://mine.test/')
    expect(got).not.toContain('wss://other.test/')

    // no choice and no defaults: every monitor
    asked.length = 0
    startLive(
      rt,
      ['wss://x.test'],
      () => {},
      () => 1000,
      liveAuthors([], []),
    )()
    expect(asked).toEqual([{ kinds: [30166], since: 1000 }])
  })
})
