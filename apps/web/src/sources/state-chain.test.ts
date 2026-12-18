import { describe, expect, it, vi } from 'vitest'
import type { NostrEvent } from 'applesauce-core/helpers'
import { nip66Since, runStateChain, stateNote } from './state-chain.ts'
import type { RequestPool } from './relay-query.ts'
import * as cvm from './cvm.ts'
import { createHealthLog } from './health-log.ts'

const patch = { url: 'wss://r.example/', state: 'online' as const }

/** An rstate with `n` relays that enforces the real page limit: above 200 it answers 400. */
function rstate(n: number) {
  const urls = Array.from({ length: n }, (_, i) => `wss://r${i}.example`)
  return {
    fetch: (async (input: RequestInfo | URL) => {
      const u = new URL(String(input))
      if (u.pathname.endsWith('/relays/online')) return Response.json({ relays: urls })
      if (u.pathname.endsWith('/relays/offline')) return Response.json({ relays: [] })
      const limit = Number(u.searchParams.get('limit'))
      const offset = Number(u.searchParams.get('offset'))
      if (limit > 200) return Response.json({ error: { code: 'VALIDATION_ERROR' } }, { status: 400 })
      return Response.json({
        relays: urls.slice(offset, offset + limit).map((relayUrl) => ({ relayUrl })),
        total: n,
      })
    }) as typeof fetch,
  }
}

describe('browser current-state chain', () => {
  it('api 402 and cvm down → nip-66 serves, the log and the note say why', async () => {
    const log = createHealthLog(null, () => 1000)
    const f = vi.fn(async () => new Response('{}', { status: 402 }))
    const out = await runStateChain({
      order: ['rest', 'cvm', 'nip66'],
      enabled: ['rest', 'cvm', 'nip66'],
      restBase: 'https://api.test/v2',
      nip66: async () => [patch],
      fetch: f as unknown as typeof fetch,
      callTool: async () => Promise.reject(new Error('relay gone')),
      log,
    })
    expect(out.source).toBe('nip66')
    expect(out.patches).toEqual([patch])
    expect(out.note).toBe('current state via nip-66 · api: payment required · cvm: relay gone')
    expect(f).toHaveBeenCalledTimes(1)
    const msgs = log.recent(1000).map((e) => `${e.src} ${e.kind}`)
    expect(msgs).toEqual(expect.arrayContaining(['rest bad', 'cvm bad', 'nip66 ok']))
  })
  it('nip-66 moved first never contacts the api', async () => {
    const f = vi.fn()
    const out = await runStateChain({
      order: ['nip66', 'rest', 'cvm'],
      enabled: ['nip66', 'rest', 'cvm'],
      restBase: 'https://api.test/v2',
      nip66: async () => [],
      fetch: f as unknown as typeof fetch,
    })
    expect(out).toMatchObject({ source: 'nip66', patches: [], skipped: [] })
    expect(f).not.toHaveBeenCalled()
  })
  it('on a complete outage the browser keeps the snapshot while workers supply fresh results', async () => {
    const out = await runStateChain({
      order: ['nip66', 'cvm'],
      enabled: ['nip66', 'cvm'],
      callTool: async () => Promise.reject(new Error('relay gone')),
      nip66: async () => Promise.reject(new Error('relays unreachable')),
    })
    expect(out.source).toBe('local')
    expect(out.note).toMatch(/^current state via local tests · nip-66: relays unreachable · cvm:/)
  })
  it('uses local checks as the last live source, even with no enabled remote transports', async () => {
    const log = createHealthLog()
    const allDown = {
      order: ['cvm', 'nip66'],
      enabled: ['cvm', 'nip66'],
      callTool: async () => Promise.reject(new Error('relay gone')),
      log,
      nip66: async () => {
        throw new Error('offline')
      },
    }
    const out = await runStateChain(allDown)
    expect(out.source).toBe('local')
    expect(out.skipped.map((x) => x.source)).toEqual(['cvm', 'nip66'])
    expect(log.recent().at(-1)?.msg).not.toContain('→ local')
    out.confirmLocal?.()
    expect(log.recent().at(-1)?.msg).toContain('→ local')
    expect((await runStateChain({ ...allDown, enabled: [] })).source).toBe('local')
    expect((await runStateChain({ ...allDown, nip66: async () => [patch] })).source).toBe('nip66')
  })
  it('keeps manual checks available without automatic switching when failover is off', async () => {
    const nip66 = vi.fn(async () => [patch])
    const out = await runStateChain({
      enabled: ['nip66', 'cvm'],
      order: ['cvm', 'nip66'],
      failover: false,
      callTool: async () => Promise.reject(new Error('relay gone')),
      nip66,
    })
    expect(nip66).not.toHaveBeenCalled()
    expect(out.source).toBe('snapshot')
    expect(out.skipped.map((s) => s.source)).toEqual(['cvm'])
  })

  it('looks up a single missing relay in order and only falls back for the requested URL', async () => {
    const fetch = vi.fn(async () => Response.json({ relay: { relayUrl: patch.url, lastSeenAt: 1000 } }))
    const options = {
      relay: patch.url,
      enabled: ['rest', 'nip66'],
      order: ['nip66', 'rest'],
      restBase: 'https://api.test/v2',
      fetch,
      nip66: async () => [],
    }
    const matched = await runStateChain(options)
    expect(matched.source).toBe('rest')
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/relays/state?relayUrl='), expect.anything())
    expect((await runStateChain({ ...options, relay: 'wss://other.example' })).source).toBe('local')
  })
  it('a healthy empty delta covers a prerendered relay only', async () => {
    const options = {
      relay: patch.url,
      enabled: ['nip66'],
      order: ['nip66'],
      nip66: async () => [],
    }
    expect((await runStateChain({ ...options, hasSnapshot: true })).source).toBe('nip66')
    expect((await runStateChain(options)).source).toBe('local')
  })

  it.each([true, false])(
    'uses a scoped CVM session for one relay and closes it (answered %s)',
    async (answered) => {
      const close = vi.fn()
      const send = vi.fn(async () => {
        if (!answered) throw new Error('unavailable')
        return { structuredContent: { relay: { relayUrl: patch.url, lastSeenAt: 1000 } } }
      })
      const connect = vi.spyOn(cvm, 'lazyCvmCallTool').mockReturnValue(Object.assign(send, { close }))
      try {
        const nip66 = vi.fn(async () => [patch])
        const config = { pubkey: 'a'.repeat(64), relays: ['wss://server.example'] }
        const out = await runStateChain({
          relay: patch.url,
          order: ['rest', 'cvm', 'nip66'],
          enabled: ['rest', 'cvm', 'nip66'],
          restBase: 'https://api.test/v2',
          cvm: config,
          nip66,
          fetch: async () => new Response('', { status: 502 }),
        })
        expect(connect).toHaveBeenCalledWith(config.pubkey, config.relays)
        expect(send).toHaveBeenCalledTimes(1)
        expect(send).toHaveBeenCalledWith('relays/state', { relayUrl: patch.url }, undefined)
        expect(close).toHaveBeenCalledTimes(1)
        expect(out.source).toBe(answered ? 'cvm' : 'nip66')
        expect(nip66).toHaveBeenCalledTimes(answered ? 0 : 1)
      } finally {
        connect.mockRestore()
      }
    },
  )

  it('nip-66 third is not asked while the api answers', async () => {
    const nip66 = vi.fn(async () => [patch])
    const callTool = vi.fn()
    const out = await runStateChain({
      order: ['rest', 'cvm', 'nip66'],
      enabled: ['rest', 'cvm', 'nip66'],
      restBase: 'https://api.test/v2',
      nip66,
      callTool,
      fetch: rstate(450).fetch,
    })
    expect(out).toMatchObject({ source: 'rest', skipped: [], note: 'current state via api' })
    expect(out.patches).toHaveLength(450)
    expect(nip66).not.toHaveBeenCalled()
    expect(callTool).not.toHaveBeenCalled()
  })
  it('api down → cvm serves, nip-66 is not asked', async () => {
    const nip66 = vi.fn(async () => [patch])
    const out = await runStateChain({
      order: ['rest', 'cvm', 'nip66'],
      enabled: ['rest', 'cvm', 'nip66'],
      restBase: 'https://api.test/v2',
      nip66,
      fetch: (async () => new Response('', { status: 502 })) as typeof fetch,
      callTool: async (name) => ({
        structuredContent: { relays: name === 'relays/online' ? ['wss://r.example'] : [], total: 1 },
      }),
    })
    expect(out).toMatchObject({ source: 'cvm', patches: [patch] })
    expect(nip66).not.toHaveBeenCalled()
  })
  it('a build without cvm leaves the slot out of the chain', async () => {
    const out = await runStateChain({
      order: ['cvm', 'nip66'],
      enabled: ['cvm', 'nip66'],
      nip66: async () => [patch],
    })
    expect(out).toMatchObject({ source: 'nip66', skipped: [] })
  })
  it('formats the note', () => {
    expect(stateNote('rest', [])).toBe('current state via api')
  })
})

describe('superseded state lookups', () => {
  const cancelled = { source: 'snapshot', patches: [], skipped: [], note: '' }
  const all = ['rest', 'cvm', 'nip66']
  const restBase = 'https://api.test/v2'

  it('does not start a provider for an already aborted signal', async () => {
    const fetch = vi.fn(rstate(1).fetch)
    const callTool = vi.fn()
    const nip66 = vi.fn()
    const log = createHealthLog()
    const result = await runStateChain({
      order: all,
      enabled: all,
      restBase,
      fetch,
      callTool,
      nip66,
      log,
      signal: AbortSignal.abort(),
    })
    expect(result).toEqual(cancelled)
    expect(fetch).not.toHaveBeenCalled()
    expect(callTool).not.toHaveBeenCalled()
    expect(nip66).not.toHaveBeenCalled()
    expect(log.recent()).toEqual([])
  })

  it.each([undefined, patch.url])('aborts an API request without failing over (%s)', async (relay) => {
    const controller = new AbortController()
    const callTool = vi.fn()
    const nip66 = vi.fn()
    const log = createHealthLog()
    let started!: (signal: AbortSignal) => void
    const request = new Promise<AbortSignal>((resolve) => (started = resolve))
    const pending = runStateChain({
      order: all,
      enabled: all,
      relay,
      restBase,
      callTool,
      nip66,
      log,
      signal: controller.signal,
      fetch: (_url, init) =>
        new Promise<Response>((_, reject) => {
          const signal = init!.signal!
          signal.addEventListener('abort', () => reject(signal.reason))
          started(signal)
        }),
    })
    const signal = await request
    controller.abort()
    expect(signal.aborted).toBe(true)
    expect(await pending).toEqual(cancelled)
    expect(callTool).not.toHaveBeenCalled()
    expect(nip66).not.toHaveBeenCalled()
    expect(log.recent()).toEqual([])
  })

  it('discards a late answer from a provider that ignores cancellation', async () => {
    const controller = new AbortController()
    const log = createHealthLog()
    let finish!: () => void
    const response = new Promise<(typeof patch)[]>((resolve) => (finish = () => resolve([patch])))
    const pending = runStateChain({
      order: all,
      enabled: ['nip66'],
      nip66: () => response,
      log,
      signal: controller.signal,
    })
    controller.abort()
    expect(await pending).toEqual(cancelled)
    finish()
    await response
    expect(log.recent()).toEqual([])
  })

  it('ignores a fallback confirmation after the lookup was superseded', async () => {
    const controller = new AbortController()
    const log = createHealthLog()
    const out = await runStateChain({
      order: all,
      enabled: ['nip66'],
      nip66: async () => {
        throw new Error('offline')
      },
      log,
      signal: controller.signal,
    })
    expect(out.confirmLocal).toBeDefined()
    controller.abort()
    out.confirmLocal?.()
    expect(log.recent().map((e) => e.src)).toEqual(['nip66'])
  })

  it('cancels the throttled pages of a directory response', async () => {
    vi.useFakeTimers()
    try {
      const controller = new AbortController()
      const fetch = vi.fn(rstate(450).fetch)
      const pending = runStateChain({
        order: all,
        enabled: all,
        restBase,
        fetch,
        nip66: vi.fn(),
        signal: controller.signal,
      })
      await vi.advanceTimersByTimeAsync(0)
      expect(fetch).toHaveBeenCalledOnce()
      expect(vi.getTimerCount()).toBeGreaterThan(0)
      controller.abort()
      expect(await pending).toEqual(cancelled)
      expect(vi.getTimerCount()).toBe(0)
      await vi.runAllTimersAsync()
      expect(fetch).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
    }
  })

  it('closes a pending CVM session without waiting for the tool or asking NIP-66', async () => {
    const controller = new AbortController()
    const close = vi.fn()
    const send = vi.fn(() => new Promise<never>(() => {}))
    const session = vi.spyOn(cvm, 'lazyCvmCallTool').mockReturnValue(Object.assign(send, { close }))
    const nip66 = vi.fn()
    const log = createHealthLog()
    try {
      const pending = runStateChain({
        order: all,
        enabled: all,
        relay: patch.url,
        nip66,
        log,
        signal: controller.signal,
        cvm: { pubkey: 'a'.repeat(64), relays: ['wss://server.example'] },
      })
      expect(send).toHaveBeenCalledWith('relays/state', { relayUrl: patch.url }, controller.signal)
      controller.abort()
      expect(await pending).toEqual(cancelled)
      expect(close).toHaveBeenCalledOnce()
      expect(nip66).not.toHaveBeenCalled()
      expect(log.recent()).toEqual([])
    } finally {
      session.mockRestore()
    }
  })

  it.each([undefined, patch.url])(
    'unsubscribes from NIP-66 without offering local probes (%s)',
    async (relay) => {
      const controller = new AbortController()
      const unsubscribe = vi.fn()
      const pool = { req: () => ({ subscribe: () => ({ unsubscribe }) }) } as unknown as RequestPool
      const nip66 = nip66Since(
        pool,
        ['wss://r.example'],
        [],
        1,
        () => [],
        () => true,
      )
      const log = createHealthLog()
      const pending = runStateChain({
        order: all,
        enabled: all,
        relay,
        nip66,
        log,
        signal: controller.signal,
      })
      controller.abort()
      expect(await pending).toEqual(cancelled)
      expect(unsubscribe).toHaveBeenCalledOnce()
      expect(log.recent()).toEqual([])
    },
  )
})

describe('nip66Since', () => {
  const ev = (id: string): NostrEvent =>
    ({ id, kind: 30166, pubkey: 'm', created_at: 500, tags: [], content: '', sig: '' }) as NostrEvent
  const pool = (
    emit: (o: { next: (e: unknown) => void; error: (e: unknown) => void; complete: () => void }) => void,
  ) => {
    const asked: unknown[] = []
    return {
      asked,
      req: (_r: string[], f: object[]) => (
        asked.push(f[0]),
        { subscribe: (o: object) => (emit(o as never), { unsubscribe() {} }) }
      ),
    } as unknown as RequestPool & { asked: unknown[] }
  }
  it('distinguishes a successful empty delta from all relays refusing the subscription', async () => {
    const query = (type: 'CLOSED' | 'EOSE' | 'ERROR') =>
      nip66Since(
        pool((o) => o.next({ type, from: 'wss://r.example' })),
        ['wss://r.example'],
        [],
        1,
        () => [],
        () => true,
      )()
    await expect(query('EOSE')).resolves.toEqual([])
    await expect(query('CLOSED')).rejects.toThrow(/closed/)
    await expect(query('ERROR')).rejects.toThrow(/closed/)
  })
  it('asks for the chosen monitors since the snapshot, keeps verified events once', async () => {
    const p = pool((o) => {
      for (const event of [
        ev('1'),
        ev('1'),
        ev('bad'),
        { kind: 1 },
        { ...ev('2'), pubkey: 'other' },
        { ...ev('3'), created_at: 1 },
      ])
        o.next({ type: 'EVENT', event })
      o.complete()
    })
    const got = await nip66Since(
      p,
      ['wss://x/'],
      ['m'],
      500,
      (es) => es.map((e) => ({ url: e.id })),
      (e) => e.id !== 'bad',
    )()
    expect(got).toEqual([{ url: '1' }])
    expect(p.asked).toEqual([{ kinds: [30166], since: 500, authors: ['m'] }])
  })
  it('limits the lookup to the requested relay and rejects unrelated reports', async () => {
    const variants = ['wss://r.example', patch.url]
    const p = pool((o) => {
      for (const url of ['wss://other.example', patch.url])
        o.next({ type: 'EVENT', event: { ...ev(url), tags: [['d', url]] } })
      o.complete()
    })
    const rows = await nip66Since(
      p,
      ['wss://x/'],
      ['m'],
      500,
      (events) => events.map((e) => ({ url: e.id })),
      () => true,
      8000,
      { limit: 1, '#d': variants },
    )()
    expect(p.asked).toEqual([{ kinds: [30166], since: 500, authors: ['m'], limit: 1, '#d': variants }])
    expect(rows).toEqual([{ url: patch.url }])
  })

  it('an error with nothing received fails the slot; a timeout without an answer also fails', async () => {
    const bad = pool((o) => o.error(new Error('closed')))
    await expect(
      nip66Since(
        bad,
        ['wss://x/'],
        [],
        1,
        () => [],
        () => true,
      )(),
    ).rejects.toThrow(/nip66: closed/)
    const slow = pool(() => {})
    await expect(
      nip66Since(
        slow,
        ['wss://x/'],
        [],
        1,
        () => [],
        () => true,
        10,
      )(),
    ).rejects.toThrow(/in time/)
    await expect(
      nip66Since(
        slow,
        [],
        [],
        1,
        () => [],
        () => true,
      )(),
    ).rejects.toThrow(/no relays/)
  })
})
