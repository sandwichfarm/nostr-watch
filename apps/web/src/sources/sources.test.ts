import { describe, expect, it, vi } from 'vitest'
import type { NostrEvent } from 'applesauce-core/helpers'
import { Breaker } from './breakers.ts'
import {
  relayKey,
  SourceError,
  validPatch,
  type DataSource,
  type MonitorInfo,
  type SourceId,
} from './contract.ts'
import { cvmSource, lazyCvmCallTool } from './cvm.ts'
import { HealthStore } from './health.ts'
import { isActive, selectMonitors } from './monitors.ts'
import { monitorsFrom10166, nip66Source, patchesFrom30166 } from './nip66.ts'
import { patchFromRest, restSource, retryAfterMs } from './rest.ts'
import { NoSourceAvailable, SourceRouter } from './router.ts'
import { supports } from './matrix.ts'

const opts = { failureThreshold: 2, cooldownMs: 1000, maxCooldownMs: 4000, paymentCooldownMs: 60_000 }

describe('Breaker', () => {
  it('opens after the threshold, probes once in half-open, and backs off', () => {
    let t = 0
    const b = new Breaker(opts, () => t)
    b.failure('x')
    expect(b.state).toBe('closed')
    b.failure('x')
    expect(b.state).toBe('open')
    expect(b.canRequest()).toBe(false)
    t = 1000
    expect(b.canRequest()).toBe(true) // probe
    expect(b.state).toBe('half-open')
    expect(b.canRequest()).toBe(false) // only one probe
    b.failure('again')
    expect(b.openUntil).toBe(3000) // doubled cooldown
    t = 3000
    expect(b.canRequest()).toBe(true)
    b.success()
    expect(b).toMatchObject({ state: 'closed', failures: 0, reason: undefined })
  })
  it('holds exactly for Retry-After and treats suspect as a probe requirement', () => {
    let t = 0
    const b = new Breaker(opts, () => t)
    b.failure('429', 250)
    expect(b.openUntil).toBe(250)
    const s = new Breaker(opts, () => t)
    s.suspect()
    expect(s.state).toBe('half-open')
    expect(s.canRequest()).toBe(true)
    expect(s.canRequest()).toBe(false)
    b.suspect() // open stays open
    expect(b.state).toBe('open')
    expect(new Breaker().state).toBe('closed')
  })
})

const fake = (id: SourceId, impl: Partial<DataSource> = {}): DataSource => ({
  id,
  capabilities: new Set(['relays.list', 'relay.state', 'monitors.list']),
  listRelays: async () => [{ url: `wss://${id}.example/` }],
  relayState: async (u) => ({ url: u }),
  listMonitors: async () => [],
  ...impl,
})

describe('SourceRouter', () => {
  it('routes in preference order and falls through to the snapshot', async () => {
    let t = 0
    const r = new SourceRouter({
      sources: [
        fake('snapshot'),
        fake('rest', { listRelays: () => Promise.reject(new Error('down')) }),
        fake('cvm'),
        fake('nip66'),
      ],
      enabled: ['rest', 'cvm', 'nip66'],
      order: ['rest', 'cvm'],
      breaker: opts,
      now: () => t,
    })
    expect(r.chain('relays.list')).toEqual(['rest', 'cvm', 'nip66', 'snapshot'])
    const res = await r.listRelays()
    expect(res.source).toBe('cvm')
    expect(res.skipped[0]).toMatchObject({ source: 'rest' })
    // correlated sibling is suspect after rest failed, but the probe succeeded and closed it
    expect(r.breaker('cvm', 'relays.list').state).toBe('closed')
    expect((await r.relayState('wss://a/')).value).toEqual({ url: 'wss://a/' })
    expect((await r.listMonitors()).source).toBe('rest')
    r.setPreferences(['nip66', 'rest', 'snapshot' as SourceId], ['cvm'])
    expect(r.chain('relays.list')).toEqual(['nip66', 'rest', 'snapshot'])
    expect(r.health.bySource()).toMatchObject({ cvm: 'closed' })
  })

  it('maps 402 and 429 onto breaker holds and reports health', async () => {
    let t = 0
    const r = new SourceRouter({
      sources: [
        fake('rest', { listRelays: () => Promise.reject(new SourceError('pay', 'payment', undefined, 402)) }),
        fake('cvm', { listRelays: () => Promise.reject(new SourceError('slow', 'rate-limit', 5000, 429)) }),
        fake('nip66', { listRelays: () => Promise.reject(new SourceError('rl', 'rate-limit')) }),
      ],
      enabled: ['rest', 'cvm', 'nip66'],
      order: ['rest', 'cvm', 'nip66'],
      breaker: opts,
      now: () => t,
    })
    const seen: unknown[] = []
    const off = r.health.subscribe((h) => seen.push(h))
    await expect(r.listRelays()).rejects.toBeInstanceOf(NoSourceAvailable)
    expect(r.breaker('rest', 'relays.list').openUntil).toBe(60_000)
    expect(r.breaker('cvm', 'relays.list').openUntil).toBe(5000)
    expect(r.breaker('nip66', 'relays.list').openUntil).toBe(1000)
    await expect(r.listRelays()).rejects.toThrow(/breaker open/)
    expect(r.health.bySource()).toEqual({ rest: 'open', cvm: 'open', nip66: 'open' })
    off()
    expect(seen.length).toBeGreaterThan(1)
  })

  it('wraps non-SourceErrors and marks correlated siblings suspect', async () => {
    const r = new SourceRouter({
      sources: [fake('cvm', { relayState: () => Promise.reject('weird') }), fake('rest')],
      enabled: ['cvm', 'rest'],
      order: ['cvm'],
      breaker: { ...opts, failureThreshold: 1 },
    })
    r.breaker('rest', 'relay.state')
    const res = await r.relayState('wss://x/')
    expect(res.source).toBe('rest')
    expect(r.breaker('cvm', 'relay.state').state).toBe('open')
  })
})

describe('HealthStore', () => {
  it('dedupes identical entries', () => {
    const h = new HealthStore()
    const fn = vi.fn()
    h.subscribe(fn)
    h.set({ source: 'rest', capability: 'relays.list', state: 'closed' })
    h.set({ source: 'rest', capability: 'relays.list', state: 'closed' })
    h.set({ source: 'rest', capability: 'relay.state', state: 'half-open' })
    expect(fn).toHaveBeenCalledTimes(3)
    expect(h.bySource()).toEqual({ rest: 'half-open' })
  })
})

describe('monitor selection (I6)', () => {
  const now = 10_000
  const m = (pubkey: string, lastSeen: number | null, frequency: number | null = 1000): MonitorInfo => ({
    pubkey,
    lastSeen,
    frequency,
    checks: [],
    geo: null,
  })
  const all = [m('a', 9000), m('b', 1000), m('c', 9500), m('d', 8000, 3600), m('e', null)]

  it('uses healthy defaults, tops up by rank, or falls back', () => {
    expect(isActive(m('x', null), now)).toBe(false)
    expect(isActive(m('d', 8000, 3600), now)).toBe(true)
    // frequency × the multiplier (1.1 by default): no fixed grace, and no frequency means it can't be judged
    expect(isActive(m('w', now - 1100), now)).toBe(true)
    expect(isActive(m('w', now - 1101), now)).toBe(false)
    expect(isActive(m('w', now - 1400), now, 1.5)).toBe(true)
    expect(isActive(m('n', now - 1, null), now)).toBe(false)
    expect(selectMonitors({ defaults: ['a', 'c'], minActive: 2, fallback: 'rank' }, all, now)).toMatchObject({
      selected: ['a', 'c'],
      mode: 'defaults',
    })
    expect(selectMonitors({ defaults: ['a', 'b'], minActive: 2, fallback: 'rank' }, all, now)).toMatchObject({
      selected: ['a', 'c'],
      mode: 'degraded',
      inactiveDefaults: ['b'],
    })
    expect(selectMonitors({ defaults: ['b', 'zz'], minActive: 1, fallback: 'rank' }, all, now)).toMatchObject(
      { selected: ['c'], mode: 'fallback' },
    )
    expect(selectMonitors({ defaults: ['b'], minActive: 1, fallback: 'none' }, all, now)).toMatchObject({
      selected: [],
      mode: 'empty',
    })
    expect(selectMonitors({ defaults: ['a', 'b'], minActive: 2, fallback: 'none' }, all, now).mode).toBe(
      'degraded',
    )
    expect(selectMonitors({ defaults: [], minActive: 1, fallback: 'rank' }, [m('b', 1)], now).mode).toBe(
      'empty',
    )
    expect(
      selectMonitors({ defaults: ['b'], minActive: 1, fallback: 'rank' }, all, now, ['d']).selected,
    ).toEqual(['d'])
    // rank ties broken by frequency then pubkey
    expect(
      selectMonitors(
        { defaults: [], minActive: 3, fallback: 'rank' },
        [m('q', 9990, 50), m('p', 9990, 50), m('r', 9990, 10)],
        now,
      ).selected,
    ).toEqual(['r', 'p', 'q'])
  })
})

const e = (over: Partial<NostrEvent>): NostrEvent => ({
  id: '0'.repeat(64),
  pubkey: 'a'.repeat(64),
  created_at: 1000,
  kind: 30166,
  tags: [],
  content: '',
  sig: '',
  ...over,
})

describe('NIP-66 adapter', () => {
  it('merges the newest event per monitor and judges state per monitor frequency', () => {
    const events = [
      e({
        tags: [
          ['d', 'wss://R.example'],
          ['rtt-open', '100'],
          ['N', '1'],
          ['R', 'auth'],
          ['n', 'clearnet'],
        ],
      }),
      e({
        created_at: 900,
        tags: [
          ['d', 'wss://r.example/'],
          ['rtt-open', '999'],
        ],
      }),
      e({
        pubkey: 'b'.repeat(64),
        created_at: 1100,
        tags: [
          ['d', 'wss://r.example/'],
          ['rtt-open', '300'],
          ['N', '11'],
          ['R', '!writes'],
        ],
      }),
      e({ tags: [] }),
      e({ kind: 1, tags: [['d', 'wss://x/']] }),
      e({ created_at: -90_000, tags: [['d', 'wss://old.example/']] }),
    ]
    const hourly = {
      freqs: new Map([
        ['aaaaaaaa', 3600],
        ['bbbbbbbb', 3600],
      ]),
      multiplier: 1.1,
    }
    // two hours on: both hourly monitors missed their 3960 s window, by less than one more window → stale
    const ps = patchesFrom30166(events, 1100 + 2 * 3600, hourly)
    expect(ps.map((p) => p.url)).toEqual(['wss://old.example/', 'wss://r.example/'])
    const r = ps[1]!
    expect(r.rtt?.open).toBe(100)
    expect(r.seenBy).toBe(0)
    expect(r.nips).toEqual([1, 11])
    expect(r.state).toBe('stale')
    expect(r.reports).toEqual([
      [3600, 1000, 'aaaaaaaa'],
      [3600, 1100, 'bbbbbbbb'],
    ])
    expect(r.requirements).toMatchObject({ writes: false })
    expect(ps[0]!.state).toBe('offline')
    // mixed frequencies: the six-hourly monitor is still current, so the relay is online, seen by one
    const mixed = patchesFrom30166(events, 1100 + 2 * 3600, {
      freqs: new Map([
        ['aaaaaaaa', 3600],
        ['bbbbbbbb', 21600],
      ]),
      multiplier: 1.1,
    })[1]!
    expect(mixed).toMatchObject({ state: 'online', seenBy: 1 })
    // the multiplier is the visitor's: at 2.0 the hourly monitor's 7200 s window still covers 7100 s
    expect(patchesFrom30166(events, 1000 + 7100, { ...hourly, multiplier: 2 })[1]).toMatchObject({
      state: 'online',
      seenBy: 2,
    })
    // no known frequency: no state at all, never a guess from a fixed window
    const blind = patchesFrom30166([e({ tags: [['d', 'wss://n/']] })], 1000)[0]!
    expect(blind.state).toBeUndefined()
    expect(blind.seenBy).toBeUndefined()
    // a 10166 in the same batch supplies the frequency
    const withAnn = patchesFrom30166(
      [e({ tags: [['d', 'wss://n/']] }), e({ kind: 10166, tags: [['frequency', '600']] })],
      1000,
    )
    expect(withAnn[0]).toMatchObject({ state: 'online', seenBy: 1, reports: [[600, 1000, 'aaaaaaaa']] })
  })

  it('reads monitors and queries through io', async () => {
    const mons = monitorsFrom10166([
      e({
        kind: 10166,
        tags: [
          ['frequency', '600'],
          ['c', 'open'],
        ],
      }),
      e({ kind: 10166, created_at: 1, tags: [] }),
      e({ kind: 10166, pubkey: 'b'.repeat(64), tags: [] }),
      e({ kind: 30166 }),
    ])
    expect(mons).toHaveLength(2)
    expect(mons[0]).toMatchObject({ frequency: 600, checks: ['open'] })
    const request = vi.fn(async (_f: unknown[]) => [e({ tags: [['d', 'wss://r/']] })])
    const s = nip66Source({ request, monitors: () => ['a'.repeat(64)], windowSec: 100 })
    expect(await s.listRelays!()).toHaveLength(1)
    expect((await s.relayState!('wss://r'))?.url).toBe('wss://r/')
    expect((request.mock.calls[1]![0] as object[])[0]).toMatchObject({ '#d': ['wss://r/', 'wss://r'] })
    await s.listMonitors!()
    const s2 = nip66Source({ request: async () => [], monitors: () => [], windowSec: 1, now: () => 5 })
    expect(await s2.relayState!('wss://none/')).toBeNull()
  })
})

describe('REST adapter', () => {
  const page = (n: number) => ({
    relays: Array.from({ length: n }, (_, i) => ({ relayUrl: `wss://r${i}.example`, lastSeenAt: 100 })),
  })
  const res = (status: number, body: unknown = {}, headers: Record<string, string> = {}) =>
    new Response(status === 304 ? null : JSON.stringify(body), { status, headers })

  it('paginates, uses safe fetch options, and revalidates with ETag', async () => {
    const calls: [string, RequestInit][] = []
    let n = 0
    const f = vi.fn(async (u: string, init: RequestInit) => {
      calls.push([u, init])
      n++
      if (u.includes('/monitors'))
        return n > 3
          ? res(304)
          : res(200, { monitors: [{ pubkey: 'a'.repeat(64), lastSeen: 5 }, {}] }, { etag: '"m"' })
      if (u.endsWith('/relays/online')) return res(200, { relays: ['wss://r0.example/'] })
      if (u.endsWith('/relays/offline')) return res(200, { relays: ['wss://r1.example'] })
      return res(200, { ...(u.includes('offset=0') ? page(2) : page(1)), total: 3 })
    })
    const s = restSource({
      base: 'http://h/',
      timeoutMs: 1000,
      rps: 1000,
      fetch: f as never,
      pageSize: 2,
      now: () => 100,
    })
    const relays = await s.listRelays!()
    // a row repeated by a list that grew between pages counts once; states are the server's, not a time window
    expect(relays.map((r) => [r.url, r.state])).toEqual([
      ['wss://r0.example/', 'online'],
      ['wss://r1.example/', 'stale'],
    ])
    expect(calls.filter(([, i]) => i.method === 'POST')).toHaveLength(2)
    n = 1
    expect(calls[0]![1]).toMatchObject({
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    })
    expect(await s.listMonitors!()).toEqual([
      { pubkey: 'a'.repeat(64), frequency: null, lastSeen: 5, checks: [], geo: null },
    ])
    expect((await s.listMonitors!()).length).toBe(1) // 304 → cached body
    expect((calls.at(-1)![1].headers as Record<string, string>)['if-none-match']).toBe('"m"')
  })

  it('never asks for more than the server allows, and refuses a partial list', async () => {
    const urls: string[] = []
    const make = (second: unknown) =>
      restSource({
        base: 'http://h',
        timeoutMs: 1000,
        rps: 1000,
        pageSize: 500,
        fetch: (async (u: string) => {
          urls.push(u)
          if (/online|offline/.test(u)) return res(200, { relays: [] })
          if (u.includes('/monitors')) return res(200, { monitors: [] })
          return res(200, u.includes('offset=0') ? { ...page(200), total: 201 } : second)
        }) as never,
      })
    await expect(make({ relays: [] }).listRelays!()).rejects.toThrow(/partial relay list/)
    await make(page(1)).listMonitors!()
    for (const u of urls.filter((x) => x.includes('limit=')))
      expect(Number(new URL(u).searchParams.get('limit'))).toBeLessThanOrEqual(200)
    const bad = restSource({
      base: 'http://h',
      timeoutMs: 1000,
      rps: 1000,
      fetch: (async (u: string) => res(200, /online|offline/.test(u) ? {} : page(1))) as never,
    })
    await expect(bad.listRelays!()).rejects.toThrow(/not a list/)
  })

  it('maps HTTP failures to typed source errors', async () => {
    const make = (r: () => Promise<Response>) =>
      restSource({ base: 'http://h', timeoutMs: 1000, rps: 1000, fetch: r as never })
    await expect(make(async () => res(402)).listRelays!()).rejects.toMatchObject({
      kind: 'payment',
      status: 402,
    })
    await expect(make(async () => res(429, {}, { 'retry-after': '3' })).listRelays!()).rejects.toMatchObject({
      kind: 'rate-limit',
      retryAfterMs: 3000,
    })
    await expect(make(async () => res(500)).listRelays!()).rejects.toMatchObject({
      kind: 'unavailable',
      status: 500,
    })
    await expect(make(async () => new Response('nope', { status: 200 })).listRelays!()).rejects.toMatchObject(
      { kind: 'invalid' },
    )
    await expect(make(() => Promise.reject(new TypeError('redirect'))).listRelays!()).rejects.toMatchObject({
      kind: 'unavailable',
    })
  })

  it('reads relay state in both shapes and throttles', async () => {
    vi.useFakeTimers()
    try {
      const bodies = [
        { relay: { relayUrl: 'wss://a' } },
        { relayUrl: 'wss://b' },
        {},
        { relay: { relayUrl: 'https://bad' } },
      ]
      const s = restSource({
        base: 'http://h',
        timeoutMs: 1000,
        rps: 2,
        fetch: (async () => res(200, bodies.shift())) as never,
      })
      const p = Promise.all([
        s.relayState!('wss://a'),
        s.relayState!('wss://b'),
        s.relayState!('x'),
        s.relayState!('y'),
      ])
      await vi.advanceTimersByTimeAsync(2000)
      expect((await p).map((r) => r?.url ?? null)).toEqual(['wss://a/', 'wss://b/', null, null])
    } finally {
      vi.useRealTimers()
    }
  })

  it('maps rstate aggregates and parses Retry-After', () => {
    const p = patchFromRest(
      {
        relayUrl: 'wss://x',
        lastSeenAt: 0,
        software: { family: { value: 'https://github.com/hoytech/strfry' }, version: { value: '1.0' } },
        requirements: { writes: { value: false }, auth: { value: true } },
        geo: { country: { value: 'DE' } },
      },
      10 * 3600,
    )
    expect(p).toMatchObject({
      state: 'stale',
      software: { family: 'strfry', version: '1.0' },
      cc: 'DE',
      requirements: { auth: true, writes: false },
    })
    // the public api carries the version as a label; what it doesn't know is left out, so a merge keeps the known value
    const strfry = { family: { value: 'https://github.com/hoytech/strfry' } }
    expect(
      patchFromRest({ relayUrl: 'wss://y', software: strfry, labels: { 'nip11.version': ['1.1.2'] } }, 0)
        .software,
    ).toEqual({ family: 'strfry', version: '1.1.2' })
    expect(patchFromRest({ relayUrl: 'wss://y', software: strfry }, 0).software).toEqual({ family: 'strfry' })
    expect(patchFromRest({ relayUrl: 'wss://y' }, 0)).toMatchObject({
      state: 'offline',
      requirements: undefined,
      software: undefined,
    })
    expect(retryAfterMs(null)).toBeUndefined()
    expect(retryAfterMs('garbage')).toBeUndefined()
    expect(retryAfterMs(new Date(5000).toUTCString(), 0)).toBe(5000)
  })
})

describe('CVM adapter', () => {
  it('times out, wraps errors, and drops malformed rows', async () => {
    vi.useFakeTimers()
    try {
      const hang = cvmSource({ callTool: () => new Promise(() => {}), timeoutMs: 50 })
      const p = expect(hang.listRelays!()).rejects.toMatchObject({ kind: 'unavailable' })
      await vi.advanceTimersByTimeAsync(60)
      await p
    } finally {
      vi.useRealTimers()
    }
    const boom = cvmSource({ callTool: () => Promise.reject(new Error('relay gone')), timeoutMs: 1000 })
    await expect(boom.listMonitors!()).rejects.toThrow(/relay gone/)
    const empty = cvmSource({
      callTool: async () => ({ structuredContent: {} }),
      timeoutMs: 1000,
      now: () => 0,
    })
    await expect(empty.listRelays!()).rejects.toThrow(/not a list/)
    expect(await empty.relayState!('wss://a')).toBeNull()
    expect(await empty.listMonitors!()).toEqual([])
    const bad = cvmSource({
      callTool: async () => ({ structuredContent: { relay: { relayUrl: 'http://x' } } }),
      timeoutMs: 1000,
    })
    expect(await bad.relayState!('http://x')).toBeNull()
  })
})

describe('CVM relay list and session', () => {
  const server = (online: string[], offline: string[], cap = 1000) =>
    vi.fn(async (name: string, a: Record<string, unknown>) => {
      const all = name === 'relays/online' ? online : offline
      const from = Number(a.offset)
      return {
        structuredContent: {
          relays: all.slice(from, from + Math.min(Number(a.limit), cap)),
          total: all.length,
        },
      }
    })
  const many = Array.from({ length: 1201 }, (_, i) => `wss://r${i}.example`)

  it('pages the server-judged online and offline lists to the end', async () => {
    const call = server(many, ['wss://down.example'])
    const got = await cvmSource({ callTool: call, timeoutMs: 1000 }).listRelays!()
    expect(got).toHaveLength(1202)
    expect(got[0]).toEqual({ url: 'wss://r0.example/', state: 'online' })
    expect(got.at(-1)).toEqual({ url: 'wss://down.example/', state: 'stale' })
    expect(call).toHaveBeenCalledTimes(4)
  })
  it('a partial list is a failure, never served', async () => {
    const call = vi.fn(async (_n: string, a: Record<string, unknown>) => ({
      structuredContent: { relays: a.offset ? [] : many.slice(0, 500), total: 1201 },
    }))
    await expect(cvmSource({ callTool: call, timeoutMs: 1000 }).listRelays!()).rejects.toThrow(/partial list/)
  })
  it('closing during connection prevents a late tool call or reconnect', async () => {
    const close = vi.fn(async () => {})
    const send = vi.fn(async () => ({}))
    const connect = vi.fn(async () => Object.assign(send, { close }))
    const call = lazyCvmCallTool('a'.repeat(64), ['wss://x'], connect)
    const pending = call('a', {})
    call.close()
    await expect(pending).rejects.toThrow('session closed')
    await expect(call('b', {})).rejects.toThrow('session closed')
    expect(send).not.toHaveBeenCalled()
    expect(close).toHaveBeenCalledTimes(1)
    expect(connect).toHaveBeenCalledTimes(1)
  })
  it('connects on the first call only, once, and closes', async () => {
    const close = vi.fn(async () => {})
    const connect = vi.fn(async () => Object.assign(async (name: string) => name, { close }))
    const call = lazyCvmCallTool('a'.repeat(64), ['wss://x'], connect)
    call.close()
    expect(connect).not.toHaveBeenCalled()
    expect(await Promise.all([call('a', {}), call('b', {})])).toEqual(['a', 'b'])
    expect(connect).toHaveBeenCalledTimes(1)
    call.close()
    await vi.waitFor(() => expect(close).toHaveBeenCalledTimes(1))
  })
})

describe('contract helpers', () => {
  it('normalises keys and validates patches', () => {
    expect(relayKey('wss://A.Example')).toBe('wss://a.example/')
    expect(relayKey('https://a')).toBe('https://a')
    expect(relayKey('not a url')).toBe('not a url')
    expect(validPatch({ url: 'wss://a/', rtt: { open: Number.NaN, read: null, write: null } })).toBe(false)
    expect(validPatch({ url: 'wss://a/', nips: [-1] })).toBe(false)
    expect(supports('rest', 'relay.state')).toBe(true)
  })
})
