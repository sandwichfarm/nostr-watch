import { describe, expect, it, vi } from 'vitest'
import type { NostrEvent } from 'applesauce-core/helpers'
import { nip66Since, runStateChain, stateNote } from './state-chain.ts'
import type { RequestPool } from './relay-query.ts'
import { createHealthLog } from './health-log.ts'

const patch = { url: 'wss://r.example/', state: 'online' as const }

describe('browser current-state chain', () => {
  it('api 402 and no cvm transport → nip-66 serves, the log and the note say why', async () => {
    const log = createHealthLog(null, () => 1000)
    const f = vi.fn(async () => new Response('{}', { status: 402 }))
    const out = await runStateChain({
      order: ['rest', 'cvm', 'nip66'],
      enabled: ['rest', 'cvm', 'nip66'],
      restBase: 'https://api.test/v2',
      nip66: async () => [patch],
      fetch: f as unknown as typeof fetch,
      log,
    })
    expect(out.source).toBe('nip66')
    expect(out.patches).toEqual([patch])
    expect(out.note).toBe(
      'current state via nip-66 · api: payment required · cvm: no transport in this build',
    )
    expect(f).toHaveBeenCalledTimes(1)
    const msgs = log.recent(1000).map((e) => `${e.src} ${e.kind}`)
    expect(msgs).toEqual(expect.arrayContaining(['rest bad', 'cvm bad', 'nip66 ok']))
  })
  it('the default order asks nip-66 first and never contacts the api', async () => {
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
  it('formats the note', () => {
    expect(stateNote('rest', [])).toBe('current state via api')
  })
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
