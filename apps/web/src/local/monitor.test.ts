import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { get } from 'svelte/store'
import { ProbePool, type Pace, type ProbeWorker } from './pool.ts'
import { TIMEOUT_MS, type Probe } from './protocol.ts'
import { LocalMonitor, localResult, summary } from './monitor.ts'
import { withLocal } from './rows.ts'
import { toRow } from '../table/row.ts'
import { _resetShared, prefs } from '../prefs/store.ts'

function probe(url: string, overrides: Partial<Probe> = {}): Probe {
  return { url, at: Date.now(), outcome: 'online', open: 42, read: 12, events: 10, ...overrides }
}
function harness(pace: Pace = 'fallback') {
  const workers: ProbeWorker[] = []
  const requests: string[] = []
  const results: Probe[] = []
  const failed = vi.fn()
  const create = () => {
    const worker: ProbeWorker = {
      postMessage: (url) => requests.push(url),
      terminate: vi.fn(),
      onmessage: null,
      onerror: null,
    }
    workers.push(worker)
    return worker
  }
  const pool = new ProbePool(create, (p) => results.push(p), failed, pace)
  const monitor = new LocalMonitor(create)
  const opened = (url: string) => {
    const event = { data: { url, opened: true } } as MessageEvent<{ url: string; opened: true }>
    for (const worker of [...workers]) worker.onmessage?.(event)
  }
  const reply = (url: string, changes: Partial<Probe> = {}) => {
    for (const worker of [...workers])
      worker.onmessage?.({ data: probe(url, changes) } as MessageEvent<Probe>)
  }
  return { monitor, pool, workers, requests, results, failed, opened, reply }
}
const urls = Array.from({ length: 35 }, (_, i) => `wss://r${i}.example`)
const [first, second, third] = urls as [string, string, string]
const catalog = urls.map((url) => toRow({ url })!)

beforeEach(() => {
  _resetShared()
  vi.useFakeTimers()
})
afterEach(() => {
  _resetShared()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('parallel probe workers', () => {
  it.each([
    ['fallback', 2, 8],
    ['exhaustive', 2, 8],
  ] as const)('bounds %s workers, deduplicates and releases on idle', (pace, workers, cap) => {
    const h = harness(pace)
    h.pool.enqueue([...urls, ...urls, 'wss://localhost', 'ws://r1.example'])
    h.pool.enqueue(urls)
    expect(h.workers).toHaveLength(workers)
    expect(h.requests).toHaveLength(cap)
    expect(h.pool.pending).toBe(urls.length)
    h.pool.enqueue([urls.at(-1)!], true)
    h.reply(first)
    expect(h.requests.at(-1)).toBe(urls.at(-1))
    h.reply(first)
    expect(h.results).toHaveLength(1)
    for (const url of h.requests) h.reply(url)
    expect(h.results).toHaveLength(urls.length)
    expect(h.pool.pending).toBe(0)
    expect(h.workers.every((w) => vi.mocked(w.terminate).mock.calls.length === 1)).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })
  it('fills the read window without opening more than eight handshakes at once', () => {
    const h = harness('exhaustive')
    const many = Array.from({ length: 80 }, (_, i) => `wss://r${i}.example`)
    h.pool.enqueue(many)
    expect(h.requests).toHaveLength(8)
    h.opened(first)
    h.opened(first)
    expect(h.requests).toHaveLength(9)
    // A failed handshake also returns its slot, and a late open cannot free it twice.
    h.reply(second, { outcome: 'failed', open: null })
    h.opened(second)
    expect(h.requests).toHaveLength(10)
    for (const url of h.requests) h.opened(url)
    expect(h.pool.active).toBe(64)
    expect(h.requests).toHaveLength(65)
    expect(h.results).toHaveLength(1)
    h.pool.stop()
    h.opened(third)
    expect(h.pool.active).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
    h.pool.enqueue(many)
    expect(h.pool.active).toBe(8)
    h.pool.stop()
  })
  it('paces passive work, promotes a manual probe, and drops late worker replies after stop', () => {
    const h = harness('passive')
    h.pool.enqueue(urls)
    vi.advanceTimersByTime(1999)
    expect(h.requests).toEqual([first])
    h.pool.enqueue([first, third], true)
    expect(h.requests).toEqual([first, third])
    vi.advanceTimersByTime(3000)
    expect(h.pool.active).toBe(2)
    h.reply(third)
    expect(h.requests.at(-1)).toBe(second)
    h.pool.stop()
    h.reply(first)
    vi.advanceTimersByTime(TIMEOUT_MS * 3)
    expect(h.requests).toHaveLength(3)
    expect(h.results).toHaveLength(1)
    expect(h.failed).not.toHaveBeenCalled()
  })
  it('stops the sweep on a crashed, stalled, or unavailable worker without reporting a relay outage', () => {
    const h = harness()
    h.pool.enqueue(urls)
    h.workers[0]!.onerror?.({} as ErrorEvent)
    expect(h.failed).toHaveBeenCalledOnce()
    expect(h.pool.pending).toBe(0)
    h.pool.enqueue([first])
    vi.advanceTimersByTime(TIMEOUT_MS + 5000)
    expect(h.failed).toHaveBeenCalledTimes(2)
    expect(h.results).toEqual([])
    const broken = new LocalMonitor(() => {
      throw new Error('workers disabled')
    })
    broken.check(first)
    broken.allowProbes(false)
    expect(get(broken).error).toMatch(/worker/)
    expect(get(broken).results.size).toBe(0)
  })
})

describe('the local monitor', () => {
  it('starts as the fourth fallback, stops on recovery, and only visits automatically when enabled', () => {
    const h = harness()
    const m = h.monitor
    m.setCatalog(catalog)
    m.visit(first)
    expect(h.requests).toEqual([])
    m.useFallback(true)
    m.allowProbes(false)
    expect(get(m)).toMatchObject({ total: 35, pending: 35, active: 8, fallback: true })
    h.reply(first)
    m.useFallback(false)
    expect(get(m).pending).toBe(0)
    expect(localResult(get(m), first + '/')?.open).toBe(42)
    m.configure('opportunistic')
    m.allowProbes(false)
    expect(get(m).pending).toBe(0)
    m.visit(second)
    m.visit(second)
    expect(get(m).pending).toBe(1)
    h.reply(second, { open: 18 })
    m.visit(second)
    expect(get(m).pending).toBe(0)
    m.check(second)
    m.allowProbes(false)
    h.reply(second, { open: 20 })
    vi.advanceTimersByTime(151)
    expect(summary(get(m))).toMatchObject({ checked: 2, median: 31, reachable: 2, failed: 0 })
    m.visit()
    m.configure('passive')
    m.allowProbes(false)
    expect(get(m)).toMatchObject({ pending: 33, active: 1 })
    m.check(urls.at(-1)!)
    m.allowProbes(false)
    expect(h.requests.at(-1)).toBe(urls.at(-1))
    m.stop()
    expect(get(m)).toMatchObject({ pending: 0, stopped: true })
    m.resume()
    m.allowProbes(false)
    expect(get(m)).toMatchObject({ pending: 33, stopped: false })
    m.configure('exhaustive')
    m.allowProbes(false)
    expect(get(m)).toMatchObject({ active: 8, pending: 33 })
    m.clear()
    expect(summary(get(m)).checked).toBe(0)
  })

  it('reports sockets waiting for a read without treating an open as a completed check', () => {
    const h = harness()
    const m = h.monitor
    m.setCatalog(catalog)
    m.configure('exhaustive')
    m.allowProbes(false)
    expect(get(m).active).toBe(8)
    for (const url of h.requests) h.opened(url)
    vi.advanceTimersByTime(151)
    expect(get(m)).toMatchObject({ active: urls.length, pending: urls.length })
    expect(get(m).results.size).toBe(0)
    m.stop()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('loads signed-in restrictions before starting and cancels old work across identities', () => {
    const h = harness()
    const m = h.monitor
    m.setNetwork('me', [], new Set(), true)
    m.setCatalog(catalog)
    m.configure('exhaustive')
    m.allowProbes(false)
    expect(h.requests).toEqual([])
    const mine = 'wss://mine.example'
    m.setNetwork('me', [mine, first, second], new Set([first]))
    expect(h.requests[0]).toBe(mine)
    expect(get(m).total).toBe(35)
    m.check(first)
    m.allowProbes(false)
    expect(h.requests).not.toContain(first)
    h.reply(mine)
    m.setNetwork('me', [mine, second], new Set([first, mine]))
    expect(localResult(get(m), mine)).toBeUndefined()
    h.reply(second)
    expect(localResult(get(m), second)).toBeDefined()
    const worker = h.workers.at(-1)!
    m.setNetwork('', [], new Set())
    worker.onmessage?.({ data: probe(mine) } as MessageEvent<Probe>)
    expect(get(m).results.size).toBe(0)
    expect(get(m).total).toBe(35)
    m.stop()
  })

  it('drops queued destinations that disappear on a network refresh', () => {
    const h = harness()
    h.monitor.setNetwork('me', [first, second, third], new Set())
    h.monitor.configure('passive')
    h.monitor.allowProbes(false)
    h.reply(first)
    h.monitor.setNetwork('me', [first, third], new Set())
    vi.advanceTimersByTime(5000)
    expect(h.requests).toEqual([first, third])
    h.monitor.stop()
  })
  it('keeps one cache per account, filters invalid rows, expires after a day and forgets on sign-out', () => {
    const data = new Map<string, string>()
    const cache = 'nw.local-tests.v2'
    const day = 24 * 3_600_000
    data.set(
      cache,
      JSON.stringify([
        probe(first, { at: Date.now() - day + 3_600_000 }),
        probe(second, { at: Date.now() - day - 1000 }),
        probe(third, { at: Date.now() + 3 * day }),
        probe('wss://localhost'),
        probe('wss://bad.example', { open: -1 }),
      ]),
    )
    vi.stubGlobal('window', { addEventListener: vi.fn() })
    vi.stubGlobal('document', { hidden: false })
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => data.set(k, v),
      removeItem: (k: string) => data.delete(k),
    })
    const h = harness()
    const m = h.monitor
    m.start()
    m.start()
    expect([...get(m).results.keys()]).toEqual([first])
    m.check(second)
    m.allowProbes(false)
    h.reply(second)
    vi.advanceTimersByTime(2000)
    expect(data.get(cache)).toContain(second)
    vi.advanceTimersByTime(3_660_000)
    expect([...get(m).results.keys()]).toEqual([second])
    m.setNetwork('me', [third], new Set())
    expect(get(m).results.size).toBe(0)
    m.check(third)
    m.allowProbes(false)
    h.reply(third)
    vi.advanceTimersByTime(2000)
    expect(data.get(cache)).not.toContain(third)
    // A reload restores the account before start(), and its results with it.
    const again = harness().monitor
    again.setNetwork('me', [], new Set(), true)
    again.start()
    again.setNetwork('me', [third], new Set())
    expect([...get(again).results.keys()]).toEqual([third])
    m.setNetwork('', [], new Set())
    expect([...data.keys()]).toEqual([cache])
    expect([...get(m).results.keys()]).toEqual([second])
    vi.advanceTimersByTime(day)
    expect(get(m).results.size).toBe(0)
  })

  it('shares catalog loads and cancels a sweep that is awaiting the directory', async () => {
    let release!: (value: Response) => void
    const fetch = vi.fn(() => new Promise<Response>((resolve) => (release = resolve)))
    vi.stubGlobal('fetch', fetch)
    const h = harness()
    const pending = h.monitor.sweep()
    const secondLoad = h.monitor.ensureCatalog()
    h.monitor.stop()
    release(Response.json({ data: catalog }))
    await Promise.all([pending, secondLoad])
    expect(fetch).toHaveBeenCalledOnce()
    expect(h.requests).toEqual([])
    await h.monitor.sweep()
    h.monitor.allowProbes(false)
    expect(h.requests.length).toBe(8)
    h.monitor.stop()
  })
  it('allows a manual probe if directory loading fails', async () => {
    vi.stubGlobal('fetch', async () => new Response('offline', { status: 503 }))
    const h = harness()
    await h.monitor.ensureCatalog()
    expect(get(h.monitor).error).toMatch(/directory/)
    h.monitor.check(first)
    h.monitor.allowProbes(false)
    expect(h.requests).toEqual([first])
    expect(get(h.monitor).error).toBe('')
  })
  it('joins a single local checker without mutating provider reports or announcing a supplemental outage', () => {
    const h = harness()
    const m = h.monitor
    const row = toRow({
      url: first + '/',
      state: 'online',
      seenBy: 3,
      reportsN: 5,
      rtt: { open: 130 },
      lastSeen: 10,
    })!
    const original = [row]
    expect(withLocal(original, get(m))).toBe(original)
    m.check(first)
    m.allowProbes(false)
    m.check(second)
    m.allowProbes(false)
    h.reply(first, { outcome: 'failed', open: null, read: null })
    h.reply(second, { outcome: 'restricted' })
    vi.advanceTimersByTime(200)
    const joined = withLocal(original, get(m))
    expect(joined[0]).toMatchObject({ state: 'online', seenBy: 4, reportsN: 6, rtt: { open: 130 } })
    expect(joined[1]).toMatchObject({
      url: second,
      state: 'online',
      requirements: { auth: true },
      monitor: 'local tests',
    })
    expect(summary(get(m))).toMatchObject({ checked: 2, median: 42, reachable: 1, failed: 1 })
    m.useFallback(true)
    m.allowProbes(false)
    expect(withLocal(original, get(m))[0]).toMatchObject({
      state: 'offline',
      seenBy: 4,
      monitor: 'local tests',
    })
    expect(row).toMatchObject({ state: 'online', seenBy: 3, rtt: { open: 130 } })
    m.clear()
    expect(withLocal(original, get(m))).toBe(original)
  })
})

function browser() {
  const events = new EventTarget()
  const data = new Map<string, string>()
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
  }
  vi.stubGlobal('localStorage', storage)
  vi.stubGlobal('window', events)
  vi.stubGlobal('document', { hidden: false })
  return { data, events }
}

describe('permission for direct connections', () => {
  it.each(['passive', 'exhaustive', 'opportunistic'] as const)(
    'requires approval before activating %s, even from a saved or imported preference',
    (mode) => {
      browser()
      const h = harness()
      const m = h.monitor
      m.visit(first)
      m.setCatalog(catalog)
      prefs().set('local.mode', mode)
      m.start()
      expect(get(m)).toMatchObject({ consent: { reason: mode }, mode: 'fallback' })
      expect(h.workers).toHaveLength(0)
      m.declineProbes()
      vi.advanceTimersByTime(60_000)
      expect(prefs().get('local.mode')).toBe('fallback')
      expect(h.workers).toHaveLength(0)
      prefs().importJson(
        JSON.stringify({
          kind: 'nostr.watch/preferences',
          prefs: { 'local.mode': mode, 'nw.local-probes.permission.v1': 'allow' },
        }),
      )
      expect(get(m)).toMatchObject({ consent: { reason: mode }, remembered: false })
      expect(h.workers).toHaveLength(0)
      m.allowProbes(false)
      expect(get(m).mode).toBe(mode)
      expect(h.requests[0]).toBe(first)
      m.stop()
      const started = h.requests.length
      m.resume()
      expect(get(m).consent?.reason).toBe(mode)
      m.declineProbes()
      expect(get(m).stopped).toBe(true)
      expect(h.requests).toHaveLength(started)
    },
  )

  it('keeps approval for a single relay distinct from an automatic directory sweep', () => {
    const h = harness()
    const m = h.monitor
    const start = vi.fn()
    m.setCatalog(catalog)
    m.visit(first)
    m.check(first)
    m.useFallback(true, start)
    expect(get(m).consent).toEqual({ reason: 'manual', url: first })
    expect(h.workers).toHaveLength(0)
    m.allowProbes(false)
    h.reply(first)
    m.setCatalog(catalog)
    expect(h.requests).toEqual([first])
    expect(start).not.toHaveBeenCalled()
    expect(get(m).fallback).toBe(false)
    m.requestFallback()
    expect(get(m).consent).toMatchObject({ reason: 'fallback' })
    m.allowProbes(false)
    expect(start).toHaveBeenCalledOnce()
    expect(get(m)).toMatchObject({ pending: 34, fallback: true })
    m.useFallback(false)
    expect(get(m)).toMatchObject({ pending: 0, fallback: false })
    m.useFallback(true)
    expect(get(m).consent?.reason).toBe('fallback')
    m.useFallback(false)
    m.allowProbes(true)
    expect(get(m)).toMatchObject({ consent: null, pending: 0, remembered: false })
  })

  it('changing providers cancels pending fallback without discarding an explicit request', () => {
    browser()
    const h = harness()
    const m = h.monitor
    m.setCatalog(catalog)
    m.start()
    m.visit(first)
    m.check(first, false)
    expect(get(m).consent).toEqual({ reason: 'fallback', url: first })
    prefs().set('sources.enabled', ['nip66'])
    m.allowProbes(true)
    expect(get(m)).toMatchObject({ consent: null, remembered: false })
    m.useFallback(true)
    expect(get(m).consent?.reason).toBe('fallback')
    prefs().set('sources.order', ['nip66', 'cvm', 'rest'])
    expect(get(m)).toMatchObject({ consent: null, outage: false, fallback: false })
    m.check(second)
    prefs().set('sources.enabled', ['rest'])
    expect(get(m).consent).toEqual({ reason: 'manual', url: second })
    expect(h.workers).toHaveLength(0)
  })

  it('does not nag after a decline or run on periodic refresh, and cancels on recovery', () => {
    browser()
    const h = harness()
    const m = h.monitor
    m.setCatalog(catalog)
    m.start()
    m.useFallback(true)
    expect(get(m)).toMatchObject({ fallback: false, consent: { reason: 'fallback' } })
    m.declineProbes()
    m.useFallback(true)
    m.setCatalog(catalog)
    vi.advanceTimersByTime(360_000)
    expect(get(m).consent).toBeNull()
    expect(h.workers).toHaveLength(0)
    m.useFallback(false)
    m.useFallback(true)
    expect(get(m).consent?.reason).toBe('fallback')
    prefs().set('sources.failover', false)
    m.allowProbes(true)
    expect(get(m)).toMatchObject({ consent: null, fallback: false, remembered: false })
    m.useFallback(true)
    m.check(first, false)
    expect(get(m).consent).toBeNull()
    m.check(first)
    expect(get(m).consent?.reason).toBe('manual')
    expect(h.workers).toHaveLength(0)
  })

  it('does not extend a directory fallback to an unlisted relay on navigation', () => {
    const h = harness()
    const m = h.monitor
    m.setCatalog(catalog.slice(0, 1))
    m.useFallback(true)
    m.allowProbes(false)
    expect(h.requests).toEqual([first])
    h.reply(first)
    m.visit(second)
    expect(h.requests).toEqual([first])
    expect(get(m).consent).toBeNull()
    m.check(second, false)
    expect(get(m).consent).toEqual({ reason: 'fallback', url: second })
    m.allowProbes(false)
    expect(h.requests).toEqual([first, second])
    m.useFallback(false)
  })

  it('revokes scoped fallback requests when a visit ends or a source recovers', () => {
    const h = harness()
    const m = h.monitor
    m.visit(first)
    m.check(first, false)
    expect(get(m).consent).toEqual({ reason: 'fallback', url: first })
    m.declineProbes()
    m.check(first, false)
    expect(get(m).consent).toBeNull()
    m.useFallback(false)
    m.check(first, false)
    expect(get(m).consent?.url).toBe(first)
    m.useFallback(false)
    m.allowProbes(true)
    m.check(first, false)
    m.visit()
    m.allowProbes(true)
    expect(h.requests).toEqual([])
    m.visit(second)
    m.check(second, false)
    m.allowProbes(false)
    expect(h.requests).toEqual([second])
    h.reply(second)
    m.check(second, false)
    expect(h.requests).toEqual([second])
    vi.advanceTimersByTime(601_000)
    m.check(second, false)
    expect(h.requests).toEqual([second, second])
    expect(get(m).fallback).toBe(false)
    m.useFallback(false)
    m.visit(first)
    m.check(first, false)
    expect(get(m).consent?.url).toBe(first)
  })

  it('removes an unstarted relay fallback on recovery without cancelling a manual sweep', async () => {
    const h = harness()
    const m = h.monitor
    m.setCatalog(catalog)
    await m.sweep()
    m.allowProbes(false)
    const extra = 'wss://visit.example'
    m.visit(extra)
    m.check(extra, false)
    m.allowProbes(false)
    expect(m.busy(extra)).toBe(true)
    m.useFallback(false)
    expect(m.busy(extra)).toBe(false)
    h.reply(first)
    expect(h.requests.at(-1)).toBe(urls[8])
    m.stop()
  })

  it('validates pre-hydration clicks against the restored account and drops newly blocked targets', () => {
    browser()
    const h = harness()
    const m = h.monitor
    m.check(first)
    m.setNetwork('me', [], new Set(), true)
    m.start()
    expect(get(m).consent).toBeNull()
    m.setNetwork('me', [first, second], new Set([first]))
    expect(get(m).consent).toBeNull()
    m.check(second)
    expect(get(m).consent?.url).toBe(second)
    m.setNetwork('me', [first, second], new Set([first, second]))
    expect(get(m).consent).toBeNull()
    m.allowProbes(true)
    expect(h.requests).toEqual([])
  })

  it('removes a pending request when the active network or user changes or checks stop', async () => {
    const h = harness()
    const m = h.monitor
    m.setNetwork('me', [first, second], new Set())
    m.setCatalog(catalog)
    m.checkNetwork()
    expect(get(m).consent).toEqual({ reason: 'network', count: 2 })
    m.setNetwork('me', [first, third], new Set())
    m.allowProbes(false)
    m.checkNetwork()
    m.setNetwork('other', [second], new Set())
    m.allowProbes(false)
    await m.sweep()
    expect(get(m).consent).toEqual({ reason: 'sweep', count: 35 })
    m.clear()
    m.allowProbes(false)
    expect(h.workers).toHaveLength(0)
    m.checkNetwork()
    m.allowProbes(false)
    expect(h.requests).toEqual([second])
    expect(get(m).stopped).toBe(true)
  })

  it('drops a pending sweep on navigation while preserving an approved run', async () => {
    const h = harness()
    const m = h.monitor
    m.setCatalog(catalog)
    m.configure('passive')
    m.allowProbes(false)
    const sweep = m.sweep()
    m.cancelPending()
    await sweep
    expect(get(m).consent).toBeNull()
    vi.advanceTimersByTime(2001)
    expect(h.requests).toEqual([first, second])
    m.stop()
  })

  it('only remembers an affirmative decision, separately from preferences, and stops on revocation', () => {
    const { data, events } = browser()
    const h = harness()
    const m = h.monitor
    m.start()
    m.check(first)
    m.declineProbes()
    m.allowProbes(true)
    expect(data.size).toBe(0)
    m.check(second)
    m.allowProbes(true)
    expect(get(m).remembered).toBe(true)
    expect(prefs().exportJson()).not.toContain('permission')
    const other = harness()
    other.monitor.start()
    other.monitor.check(third)
    expect(other.requests).toEqual([third])
    m.forgetPermission()
    expect(get(m)).toMatchObject({ pending: 0, remembered: false })
    events.dispatchEvent(Object.assign(new Event('storage'), { key: null }))
    expect(get(other.monitor)).toMatchObject({ pending: 0, remembered: false })
    other.monitor.check(first)
    expect(get(other.monitor).consent?.url).toBe(first)
    expect(other.requests).toEqual([third])
  })

  it('grants only the current action when saving is unavailable', () => {
    browser()
    vi.stubGlobal('localStorage', {
      getItem() {
        throw new Error('unavailable')
      },
      setItem() {
        throw new Error('unavailable')
      },
    })
    const h = harness()
    h.monitor.start()
    h.monitor.check(first)
    h.monitor.allowProbes(true)
    h.monitor.check(second)
    expect(h.requests).toEqual([first])
    expect(get(h.monitor)).toMatchObject({ remembered: false, consent: { url: second } })
  })
})

describe('check frequency', () => {
  it('rechecks on the chosen schedule and keeps a due result until its replacement arrives', () => {
    browser()
    const h = harness()
    const m = h.monitor
    m.setCatalog(catalog.slice(0, 1))
    m.start()
    prefs().set('local.mode', 'exhaustive')
    m.allowProbes(false)
    h.reply(first)
    vi.advanceTimersByTime(23 * 3_600_000)
    expect(h.requests).toEqual([first])
    vi.advanceTimersByTime(3_600_000)
    expect(h.requests).toEqual([first, first])
    expect(localResult(get(m), first)).toBeDefined()
    h.reply(first)
    prefs().set('local.every', 60)
    vi.advanceTimersByTime(59 * 60_000)
    expect(h.requests).toHaveLength(2)
    vi.advanceTimersByTime(60_000)
    expect(h.requests).toHaveLength(3)
    h.reply(first)
    // A longer schedule keeps the result for as long as it counts.
    prefs().set('local.every', 3 * 1440)
    vi.advanceTimersByTime(2 * 24 * 3_600_000)
    expect(h.requests).toHaveLength(3)
    expect(localResult(get(m), first)).toBeDefined()
    m.stop()
  })

  it('removes results another tab saved for a signed-out account', () => {
    browser()
    const removeItem = vi.fn()
    const key = 'nw.local-tests.v2'
    vi.stubGlobal('localStorage', { [key]: '', [`${key}:me`]: '', [`${key}:old`]: '', removeItem })
    const { monitor } = harness()
    monitor.setNetwork('me', [], new Set(), true)
    monitor.start()
    expect(removeItem.mock.calls).toEqual([[`${key}:old`]])
  })

  it('shares results between open tabs, and clears them in both', () => {
    const { data, events } = browser()
    const key = 'nw.local-tests.v2'
    const a = harness()
    const b = harness()
    a.monitor.start()
    b.monitor.start()
    for (const [h, url] of [
      [a, first],
      [b, second],
    ] as const) {
      h.monitor.check(url)
      h.monitor.allowProbes(false)
      h.reply(url)
      vi.advanceTimersByTime(2000)
    }
    expect(
      JSON.parse(data.get(key)!)
        .map((p: Probe) => p.url)
        .sort(),
    ).toEqual([first, second])
    const changed = (newValue: string | null) =>
      events.dispatchEvent(Object.assign(new Event('storage'), { key, newValue }))
    changed(data.get(key)!)
    expect(get(a.monitor).results.size).toBe(2)
    b.monitor.clear()
    expect(data.has(key)).toBe(false)
    changed(null)
    expect(get(a.monitor).results.size).toBe(0)
  })
})

describe('lists mode', () => {
  const lists = new Map([
    ['30002:favorites', [first, second]],
    ['30002:community', [second, third]],
    ['10007:', [urls[3]!]],
  ])
  const all = [first, second, third, urls[3]!]
  function signedIn() {
    const page = browser()
    const h = harness()
    const m = h.monitor
    m.setCatalog(catalog)
    m.setNetwork('me', [], new Set(), true)
    m.start()
    const sync = (next: ReadonlyMap<string, string[]> = lists, blocked = new Set<string>()) =>
      m.setNetwork('me', all, blocked, false, next)
    return { ...page, h, m, sync }
  }

  it('asks once, then checks only the chosen relays, also on visits and during an outage', async () => {
    const { h, m, sync } = signedIn()
    sync()
    m.useLists(['30002:favorites', '30002:community'])
    expect(get(m).consent).toEqual({ reason: 'lists' })
    expect(h.workers).toHaveLength(0)
    m.allowProbes(false)
    expect(h.requests).toEqual([first, second, third])
    for (const url of [first, second, third]) h.reply(url)
    m.visit(urls[9])
    m.useFallback(true)
    expect(get(m)).toMatchObject({ consent: null, fallback: true, pending: 0 })
    vi.advanceTimersByTime(11 * 60_000)
    expect(new Set(h.requests)).toEqual(new Set([first, second, third]))
    m.useFallback(false)
    for (const url of [first, second, third]) h.reply(url)
    await m.sweep()
    expect(get(m).consent).toEqual({ reason: 'sweep', count: 3 })
    m.declineProbes()
    m.stop()
  })

  it('asks again for an added list, keeps the approved ones on cancel, and narrows without asking', () => {
    const { h, m, sync } = signedIn()
    sync()
    m.useLists(['30002:favorites'])
    m.allowProbes(false)
    for (const url of [first, second]) h.reply(url)
    m.useLists(['30002:favorites', '10007:'])
    expect(get(m).consent).toEqual({ reason: 'lists' })
    m.declineProbes()
    expect(get(m)).toMatchObject({ consent: null, mode: 'lists', lists: ['30002:favorites'] })
    expect(prefs().get('local.lists')).toEqual(['30002:favorites'])
    expect(h.requests).toEqual([first, second])
    m.useLists(['30002:favorites', '10007:'])
    m.allowProbes(false)
    expect(h.requests.at(-1)).toBe(urls[3])
    h.reply(urls[3]!)
    m.useLists(['10007:'])
    expect(get(m)).toMatchObject({ consent: null, lists: ['10007:'] })
    expect([...get(m).listed]).toEqual([urls[3]])
    m.stop()
    m.useLists(['10007:'])
    expect(get(m).consent).toEqual({ reason: 'lists' })
    m.allowProbes(false)
    expect(get(m).stopped).toBe(false)
    // Unchecking the last list switches the mode off.
    prefs().set('local.lists', [])
    expect(prefs().get('local.mode')).toBe('fallback')
    expect(get(m)).toMatchObject({ mode: 'fallback', lists: [] })
  })

  it('follows edits to a chosen list and leaves blocked relays out', () => {
    const { h, m, sync } = signedIn()
    sync()
    m.useLists(['30002:favorites'])
    m.allowProbes(false)
    h.reply(first)
    h.reply(second)
    sync(new Map([['30002:favorites', [first, third]]]))
    expect(h.requests.at(-1)).toBe(third)
    sync(new Map([['30002:favorites', [first]]]))
    expect(get(m).pending).toBe(0)
    sync(lists, new Set([first]))
    expect([...get(m).listed]).toEqual([second])
    expect(localResult(get(m), first)).toBeUndefined()
    m.stop()
  })

  it('waits for the account after a reload, and drops the choice on sign-out', () => {
    const { h, m, sync, data } = signedIn()
    data.set('nw.local-probes.permission.v1', 'allow')
    m.start()
    prefs().set('local.lists', ['30002:favorites'])
    prefs().set('local.mode', 'lists')
    expect(get(m)).toMatchObject({ consent: null, mode: 'fallback' })
    expect(prefs().get('local.mode')).toBe('lists')
    sync()
    expect(get(m).consent).toEqual({ reason: 'lists' })
    m.allowProbes(false)
    expect(h.requests).toEqual([first, second])
    m.setNetwork('', [], new Set())
    expect(get(m)).toMatchObject({ mode: 'fallback', lists: [], pending: 0 })
    expect(prefs().get('local.mode')).toBe('fallback')
    expect(prefs().get('local.lists')).toEqual([])
    // Signed out, an imported choice cannot start anything.
    prefs().set('local.lists', ['30002:favorites'])
    prefs().set('local.mode', 'lists')
    expect(get(m)).toMatchObject({ consent: null, mode: 'fallback' })
  })
})
