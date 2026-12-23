import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  type NostrEvent,
  type Filter,
} from 'applesauce-core/helpers'
import { createRuntime, getRuntime, setRuntime } from '../runtime/store.ts'
import { prefs } from '../prefs/index.ts'
import { selectedAuthors, watchFilters, watchLive, watchReceiver } from './live.ts'
import type { FeedStatus, WatchEvent, WatchSeed } from './model.ts'

const sk = generateSecretKey()
const key = getPublicKey(sk)
const other = generateSecretKey()
const otherKey = getPublicKey(other)
const NOW = 1800000000
const seed: WatchSeed = {
  at: NOW - 100,
  network: {
    relays: 0,
    online: 0,
    stale: 0,
    offline: 0,
    operators: 0,
    monitors: 1,
    software: 0,
    medianOpen: null,
  },
  operators: {},
  monitors: [],
  relays: [],
  software: [],
  changes: [],
  observations: [],
}
const report = (url: string, at = NOW, secret = sk) =>
  finalizeEvent({ kind: 30166, created_at: at, content: '', tags: [['d', url]] }, secret)
const init = (at = NOW) =>
  finalizeEvent(
    {
      kind: 1066,
      created_at: at,
      content: '',
      tags: [
        ['r', 'wss://new.example'],
        ['O', 'init'],
      ],
    },
    sk,
  )
const update = (at = NOW) =>
  finalizeEvent(
    {
      kind: 1066,
      created_at: at,
      content: '',
      tags: [
        ['r', 'wss://changed.example'],
        ['C', 'version', '1', '2'],
      ],
    },
    sk,
  )
const wanted = new Set([key])

function fakeWatchPool(rt: ReturnType<typeof createRuntime>) {
  const filters: Filter[][] = []
  const callbacks: ((m: unknown) => void)[] = []
  let stopped = 0
  const fake = rt.pool as unknown as { relay: () => unknown; req: (urls: string[], f: Filter[]) => unknown }
  fake.relay = () => ({ message$: { subscribe: () => ({ unsubscribe() {} }) } })
  fake.req = (_urls, f) => {
    filters.push(f)
    return {
      subscribe: (observer: { next: (m: unknown) => void }) => {
        callbacks.push(observer.next)
        return {
          unsubscribe: () => {
            stopped++
          },
        }
      },
    }
  }
  return {
    filters,
    emit: (m: unknown, subscription = callbacks.length - 1) => callbacks[subscription]?.(m),
    push: (e: NostrEvent, subscription = callbacks.length - 1) =>
      callbacks[subscription]?.({ type: 'EVENT', event: e }),
    stopped: () => stopped,
  }
}

describe('watch live feed', () => {
  afterEach(() => vi.useRealTimers())

  it('uses an author-filtered five-minute replay window for each event kind', () => {
    expect(watchFilters(NOW, [key])).toEqual([
      { kinds: [30166], since: NOW - 300, limit: 1500, authors: [key] },
      { kinds: [1066], since: NOW - 300, limit: 500, authors: [key], '#O': ['init'] },
      {
        kinds: [1066],
        since: NOW - 300,
        limit: 500,
        authors: [key],
        '#C': ['software', 'version', 'pubkey', 'self', 'nips', 'name'],
      },
    ])
  })

  it.each([1, 12, 30])(
    'uses a %i-minute catch-up window consistently for filters and received events',
    (minutes) => {
      const since = NOW - minutes * 60
      expect(watchFilters(NOW, [key], minutes)).toEqual([
        { kinds: [30166], since, limit: 1500, authors: [key] },
        { kinds: [1066], since, limit: 500, authors: [key], '#O': ['init'] },
        {
          kinds: [1066],
          since,
          limit: 500,
          authors: [key],
          '#C': ['software', 'version', 'pubkey', 'self', 'nips', 'name'],
        },
      ])
      const got: WatchEvent[] = []
      const receive = watchReceiver(
        createRuntime(null),
        seed,
        (e) => got.push(e),
        () => NOW,
        minutes,
      )
      expect(receive(report('wss://old.example', since - 1), wanted)).toBe(false)
      expect(receive(init(since - 1), wanted)).toBe(false)
      expect(receive(update(since - 1), wanted)).toBe(false)
      expect(receive(report('wss://boundary.example', since), wanted)).toBe(true)
      expect(receive(init(since), wanted)).toBe(true)
      expect(receive(update(since), wanted)).toBe(true)
      expect(receive(report('wss://future.example', NOW + 301), wanted)).toBe(false)
      expect(got.map((e) => e.kind)).toEqual(['check', 'init', 'update'])
    },
  )

  it('rejects forged, unrelated, invalid, old and far-future events, and deduplicates verified ids', async () => {
    const rt = createRuntime(null)
    const got: WatchEvent[] = []
    const receive = watchReceiver(
      rt,
      seed,
      (e) => got.push(e),
      () => NOW,
    )
    const good = report('wss://good.example')
    const forged = { ...JSON.parse(JSON.stringify(good)), sig: '0'.repeat(128) }
    expect(receive(forged, wanted)).toBe(false)
    expect(receive(good, wanted)).toBe(true)
    expect(receive(good, wanted)).toBe(true)
    expect(receive(report('wss://unselected.example', NOW, other), wanted)).toBe(false)
    expect(receive(report('https://bad.example'), wanted)).toBe(false)
    expect(receive(report('wss://old.example', NOW - 301), wanted)).toBe(false)
    expect(receive(report('wss://boundary.example', NOW - 300), wanted)).toBe(true)
    expect(receive(report('wss://future.example', NOW + 301), wanted)).toBe(false)
    expect(receive(init(NOW - 301), wanted)).toBe(false)
    expect(receive(init(NOW - 300), wanted)).toBe(true)
    expect(receive(update(NOW - 301), wanted)).toBe(false)
    expect(receive(update(NOW - 300), wanted)).toBe(true)
    expect(got.map((e) => e.kind)).toEqual(['check', 'check', 'init', 'update'])
    await Promise.resolve()
    expect(rt.eventStore.getEvent(good.id)).toBeTruthy()
  })

  it('keeps delivering when shared storage rejects an event', async () => {
    const rt = createRuntime(null)
    vi.spyOn(rt.eventStore, 'add').mockImplementation(() => {
      throw new Error('unavailable')
    })
    const got: WatchEvent[] = []
    const receive = watchReceiver(
      rt,
      seed,
      (e) => got.push(e),
      () => NOW,
    )
    expect(receive(report('wss://first.example'), wanted)).toBe(true)
    await Promise.resolve()
    expect(receive(report('wss://second.example'), wanted)).toBe(true)
    await Promise.resolve()
    expect(got).toHaveLength(2)
  })

  it('reports an empty EOSE as live, retries failure, and stops on preference disable and teardown', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW * 1000)
    const original = getRuntime()
    const rt = createRuntime(null)
    setRuntime(rt)
    const p = prefs()
    const enabled = p.get('table.live')
    const selected = p.get('monitors.selected')
    const sources = p.get('sources.enabled')
    p.set('table.live', true)
    p.set('sources.enabled', ['nip66'])
    p.set('monitors.selected', [key])
    const statuses: FeedStatus[] = []
    const got: WatchEvent[] = []
    const { filters, emit, push, stopped } = fakeWatchPool(rt)
    const host = { dataset: { live: 'wss://source.example', monitors: key } } as unknown as HTMLElement
    const stop = watchLive(
      host,
      seed,
      (e) => got.push(e),
      (status) => statuses.push(status),
    )
    try {
      expect(statuses).toEqual(['connecting'])
      expect(filters[0]?.[0]?.authors).toEqual([key])
      emit({ type: 'EOSE' })
      expect(statuses).toEqual(['connecting', 'live'])
      push(report('wss://good.example'))
      emit({ type: 'ERROR' })
      expect(statuses.at(-1)).toBe('offline')
      expect(stopped()).toBe(1)
      await vi.advanceTimersByTimeAsync(15000)
      expect(statuses.at(-1)).toBe('connecting')
      expect(filters).toHaveLength(2)
      expect(filters[1]?.map((f) => f.since)).toEqual([NOW + 15 - 300, NOW + 15 - 300, NOW + 15 - 300])
      // Relays may still return older events even after a fresh reconnect.
      push(report('wss://stale.example', NOW - 300))
      push(init(NOW - 300))
      push(update(NOW - 300))
      expect(got).toHaveLength(1)
      push(report('wss://second.example', NOW + 15))
      expect(statuses.at(-1)).toBe('live')
      expect(got).toHaveLength(2)
      p.set('table.live', false)
      expect(statuses.at(-1)).toBe('disabled')
      push(report('wss://ignored.example', NOW + 15))
      expect(got).toHaveLength(2)
      expect(stopped()).toBe(2)
    } finally {
      stop()
      p.set('table.live', enabled)
      p.set('sources.enabled', sources)
      p.set('monitors.selected', selected)
      setRuntime(original)
    }
    await vi.advanceTimersByTimeAsync(30000)
    expect(filters).toHaveLength(2)
    expect(stopped()).toBe(2)
  })

  it('recomputes the configured catch-up window after the configured response timeout and retry delay', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW * 1000)
    const original = getRuntime()
    const rt = createRuntime(null)
    setRuntime(rt)
    const p = prefs()
    const enabled = p.get('table.live')
    const selected = p.get('monitors.selected')
    const sources = p.get('sources.enabled')
    p.set('table.live', true)
    p.set('sources.enabled', ['nip66'])
    p.set('monitors.selected', [key])
    const statuses: FeedStatus[] = []
    const got: WatchEvent[] = []
    const pool = fakeWatchPool(rt)
    const host = { dataset: { live: 'wss://source.example', monitors: key } } as unknown as HTMLElement
    const stop = watchLive(
      host,
      seed,
      (e) => got.push(e),
      (status) => statuses.push(status),
      undefined,
      2,
      5,
      3,
    )
    try {
      expect(pool.filters[0]?.map((f) => f.since)).toEqual([NOW - 120, NOW - 120, NOW - 120])
      await vi.advanceTimersByTimeAsync(2999)
      expect(statuses).toEqual(['connecting'])
      await vi.advanceTimersByTimeAsync(1)
      expect(statuses).toEqual(['connecting', 'offline'])
      expect(pool.stopped()).toBe(1)
      await vi.advanceTimersByTimeAsync(4999)
      expect(pool.filters).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(1)
      expect(statuses.at(-1)).toBe('connecting')
      expect(pool.filters).toHaveLength(2)
      const since = NOW + 8 - 120
      expect(pool.filters[1]?.map((f) => f.since)).toEqual([since, since, since])
      pool.push(report('wss://stale.example', since - 1))
      pool.push(init(since - 1))
      pool.push(update(since - 1))
      expect(got).toHaveLength(0)
      pool.push(report('wss://boundary.example', since))
      pool.push(init(since))
      pool.push(update(since))
      expect(got.map((e) => e.kind)).toEqual(['check', 'init', 'update'])
      expect(statuses.at(-1)).toBe('live')
    } finally {
      stop()
      p.set('table.live', enabled)
      p.set('sources.enabled', sources)
      p.set('monitors.selected', selected)
      setRuntime(original)
    }
    await vi.advanceTimersByTimeAsync(20_000)
    expect(pool.filters).toHaveLength(2)
  })

  it('uses the same custom and automatic monitor selection as the rest of the site', () => {
    const p = prefs()
    const selected = p.get('monitors.selected')
    const minActive = p.get('monitors.minActive')
    const host = { dataset: { monitors: key, monitorFill: `1:${otherKey}` } } as unknown as HTMLElement
    try {
      p.set('monitors.selected', [])
      p.set('monitors.minActive', 2)
      expect(selectedAuthors(host)).toEqual([key, otherKey])
      p.set('monitors.minActive', 1)
      expect(selectedAuthors(host)).toEqual([key])
      p.set('monitors.selected', [otherKey])
      expect(selectedAuthors(host)).toEqual([otherKey])
      p.set('monitors.selected', [])
      const noDefaults = { dataset: {} } as unknown as HTMLElement
      expect(selectedAuthors(noDefaults)).toEqual([])
      expect(
        watchFilters(NOW, selectedAuthors(noDefaults)).every((filter) => filter.authors === undefined),
      ).toBe(true)
    } finally {
      p.set('monitors.selected', selected)
      p.set('monitors.minActive', minActive)
    }
  })

  it('synchronously changes effective authors, clearing deduplication and cached context even across replay mode', () => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW * 1000)
    const original = getRuntime()
    const rt = createRuntime(null)
    setRuntime(rt)
    const p = prefs()
    const enabled = p.get('table.live')
    const selected = p.get('monitors.selected')
    const sources = p.get('sources.enabled')
    const minActive = p.get('monitors.minActive')
    p.set('table.live', true)
    p.set('sources.enabled', ['nip66'])
    p.set('monitors.selected', [key, otherKey])
    const pool = fakeWatchPool(rt)
    const host = { dataset: { live: 'wss://source.example', monitors: key } } as unknown as HTMLElement
    const got: WatchEvent[] = []
    const authorChanges: string[][] = []
    const stoppedBeforeCallback: number[] = []
    const statuses: FeedStatus[] = []
    const stop = watchLive(
      host,
      seed,
      (e) => got.push(e),
      (status) => statuses.push(status),
      (authors) => {
        authorChanges.push(authors)
        stoppedBeforeCallback.push(pool.stopped())
      },
    )
    const good = report('wss://valid.example')
    const context = finalizeEvent(
      {
        kind: 30166,
        created_at: NOW,
        content: '',
        tags: [
          ['d', 'wss://context.example'],
          ['p', 'a'.repeat(64)],
          ['s', 'strfry'],
        ],
      },
      other,
    )
    try {
      expect(authorChanges).toEqual([])
      expect(pool.filters[0]?.[0]?.authors).toEqual([key, otherKey])
      pool.push(good)
      pool.push(context)
      expect(got).toHaveLength(2)
      expect(got[1]?.relay).toMatchObject({ operator: 'a'.repeat(64), family: 'strfry' })

      // Reordering a custom selection and changing its unused auto-fill threshold leave its effective set unchanged.
      p.set('monitors.selected', [otherKey, key])
      p.set('monitors.minActive', minActive === 1 ? 2 : 1)
      expect(pool.filters).toHaveLength(1)
      expect(authorChanges).toEqual([])

      p.set('monitors.selected', [key])
      expect(authorChanges).toEqual([[key]])
      expect(stoppedBeforeCallback).toEqual([1])
      expect(pool.filters[1]?.[0]?.authors).toEqual([key])
      pool.push(report('wss://stale.example'), 0) // an old subscription must never deliver again
      expect(got).toHaveLength(2)
      pool.push(context) // author no longer selected
      expect(got).toHaveLength(2)
      pool.push(good) // an ID previously delivered by a still-selected monitor is new to this selection
      pool.push(report('wss://context.example'))
      expect(got).toHaveLength(4)
      expect(got[3]?.relay).toMatchObject({ operator: null, family: null })

      p.set('table.live', false)
      expect(statuses.at(-1)).toBe('disabled')
      p.set('monitors.selected', [otherKey])
      expect(authorChanges).toEqual([[key], [otherKey]])
      expect(pool.filters).toHaveLength(2)
      p.set('monitors.selected', []) // return to the configured defaults while replay is active
      expect(authorChanges).toEqual([[key], [otherKey], [key]])
      expect(pool.filters).toHaveLength(2)
      p.set('table.live', true)
      expect(pool.filters[2]?.[0]?.authors).toEqual([key])
      expect(authorChanges).toHaveLength(3)
      pool.push(good)
      expect(got).toHaveLength(5)
    } finally {
      stop()
      p.set('table.live', enabled)
      p.set('sources.enabled', sources)
      p.set('monitors.selected', selected)
      p.set('monitors.minActive', minActive)
      setRuntime(original)
    }
  })
})
