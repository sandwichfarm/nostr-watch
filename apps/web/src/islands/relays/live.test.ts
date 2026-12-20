import { describe, expect, it } from 'vitest'
import { byKey, mergePatch, queuedPatch, startLive } from './live.ts'
import type { RelayPatch } from '../../sources/contract.ts'
import { getSnapshot } from '../../data/snapshot.ts'
import { createRuntime } from '../../runtime/store.ts'
import { liveAuthors } from '../../sources/monitors.ts'
import { NOSTR_WATCH_MONITORS } from '../../config/defaults.ts'
import { finalizeEvent, generateSecretKey, getPublicKey, type NostrEvent } from 'applesauce-core/helpers'

const r = getSnapshot().relays[0]!

describe('live merge', () => {
  it('coalesces paused updates without losing distinct monitor reports or newer measurements', () => {
    const latest: RelayPatch = {
      url: r.url,
      lastSeen: 200,
      reports: [[60, 200, '11111111']],
      rtt: { open: 75, read: 90, write: null },
    }
    const older: RelayPatch = {
      url: r.url,
      lastSeen: 150,
      reports: [[60, 150, '22222222']],
      rtt: { open: 11, read: 22, write: null },
    }
    const merged = queuedPatch(queuedPatch(undefined, latest), older)
    expect(merged.reports).toEqual([...latest.reports!, ...older.reports!])
    expect(merged.rtt).toEqual(latest.rtt)
    expect(queuedPatch(merged, { url: r.url, lastSeen: 250, reports: [] }).reports).toEqual([])
  })

  it('does not let a late catch-up overwrite newer probe values', () => {
    const live = { ...r, lastSeen: 200, rtt: { open: 77, read: 23, write: null } }
    const late = { url: live.url, lastSeen: 150, rtt: { open: 222, read: 11, write: null } }
    expect(mergePatch(live, late)).toEqual({ row: live, changed: [] })
    const merged = mergePatch(
      { ...live, reports: [[100, 200, '11111111']] },
      { ...late, reports: [[100, 150, '22222222']] },
      { now: 210, multiplier: 2 },
    ).row
    expect(merged.reports).toHaveLength(2)
    expect(merged.lastSeen).toBe(200)
    expect(merged.rtt).toEqual(live.rtt)
  })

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
  /** a pool whose subscription is driven by the test: `emit` sends a message, `asked` holds the filters */
  function fakePool(rt: ReturnType<typeof createRuntime>) {
    const asked: unknown[] = []
    let next: ((m: unknown) => void) | undefined
    let stopped = 0
    ;(rt.pool as unknown as { subscription: (r: string[], f: unknown) => unknown }).subscription = (_, f) => {
      asked.push(f)
      return {
        subscribe: (o: { next: (m: unknown) => void }) => {
          next = o.next
          return { unsubscribe: () => void stopped++ }
        },
      }
    }
    return { asked, emit: (m: unknown) => next?.(m), stopped: () => stopped }
  }
  const sk = generateSecretKey()
  const other = generateSecretKey()
  const report = (d: string, at = 1001, key = sk): NostrEvent =>
    finalizeEvent(
      {
        kind: 30166,
        created_at: at,
        tags: [
          ['d', d],
          ['rtt-open', '100'],
        ],
        content: '',
      },
      key,
    )
  const tick = () => new Promise((r) => setTimeout(r, 20))

  it('turns live reports into patches, batched, and stops cleanly', async () => {
    const rt = createRuntime(null)
    const pool = fakePool(rt)
    const got: string[][] = []
    const stop = startLive(
      rt,
      ['wss://x.test'],
      (p) => got.push(p.map((x) => x.url)),
      () => 1000,
      [],
      undefined,
      5,
    )
    expect(pool.asked).toEqual([{ kinds: [30166], since: 1000 }])
    pool.emit('EOSE')
    const a = report('wss://a.test/')
    pool.emit(a)
    pool.emit(a) // the same report from a second relay
    pool.emit(report('wss://b.test/'))
    // a plain copy (no cached verification) with a bad signature
    pool.emit({ ...JSON.parse(JSON.stringify(report('wss://forged.test/'))), sig: '0'.repeat(128) })
    await tick()
    expect(got).toEqual([['wss://a.test/', 'wss://b.test/']])
    // kept in the shared store too
    expect(rt.eventStore.getEvent(a.id)).toBeTruthy()
    stop()
    expect(pool.stopped()).toBe(1)
  })

  // the bug: patches came from the store's timeline, a storage worker round trip; when it timed out (the snapshot
  // backfill keeps the worker busy) the timeline errored and no live report ever reached the rows again
  it('keeps delivering when the store is slow or failing', async () => {
    const rt = createRuntime(null)
    const pool = fakePool(rt)
    const store = rt.eventStore as unknown as { add: () => unknown; timeline: () => unknown }
    store.add = () => Promise.reject(new Error('rpc timeout: add'))
    store.timeline = () => {
      throw new Error('rpc timeout: getTimeline')
    }
    const got: string[] = []
    const stop = startLive(
      rt,
      ['wss://x.test'],
      (p) => got.push(...p.map((x) => x.url)),
      () => 1000,
      [],
      undefined,
      5,
    )
    pool.emit(report('wss://a.test/'))
    await tick()
    pool.emit(report('wss://b.test/', 1500))
    await tick()
    stop()
    expect(got).toEqual(['wss://a.test/', 'wss://b.test/'])
  })

  // the /monitors/ "use" choice (preference monitors.selected) decides whose reports the live layer reads
  it('reads only the chosen monitors, else the build defaults', async () => {
    const [a, b] = NOSTR_WATCH_MONITORS as [string, string]
    expect(liveAuthors([], NOSTR_WATCH_MONITORS)).toEqual(NOSTR_WATCH_MONITORS)
    expect(liveAuthors([b, b, 'nope', 7], NOSTR_WATCH_MONITORS)).toEqual([b])
    expect(liveAuthors(undefined, [])).toEqual([])

    const rt = createRuntime(null)
    const pool = fakePool(rt)
    const mine = getPublicKey(sk)
    const got: string[] = []
    const stop = startLive(
      rt,
      ['wss://x.test'],
      (p) => got.push(...p.map((x) => x.url)),
      () => 1000,
      [mine],
      undefined,
      5,
    )
    expect(pool.asked).toEqual([{ kinds: [30166], since: 1000, authors: [mine] }])
    pool.emit(report('wss://other.test/', 1001, other))
    pool.emit(report('wss://mine.test/'))
    await tick()
    stop()
    expect(got).toEqual(['wss://mine.test/'])

    // no choice and no defaults: every monitor
    pool.asked.length = 0
    startLive(
      rt,
      ['wss://x.test'],
      () => {},
      () => 1000,
      liveAuthors([], []),
    )()
    expect(pool.asked).toEqual([{ kinds: [30166], since: 1000 }])
  })
})
