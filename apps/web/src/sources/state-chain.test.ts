import { describe, expect, it, vi } from 'vitest'
import type { NostrEvent } from 'applesauce-core/helpers'
import { nip66Since, runStateChain, stateNote } from './state-chain.ts'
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
  it('every source failing leaves the snapshot serving, with the reasons', async () => {
    const out = await runStateChain({
      order: ['nip66', 'cvm'],
      enabled: ['nip66', 'cvm'],
      callTool: async () => Promise.reject(new Error('relay gone')),
      nip66: async () => Promise.reject(new Error('relays unreachable')),
    })
    expect(out.source).toBe('snapshot')
    expect(out.note).toMatch(/^current state via the build snapshot · nip-66: relays unreachable · cvm:/)
  })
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

describe('nip66Since', () => {
  const ev = (id: string): NostrEvent =>
    ({ id, kind: 30166, pubkey: 'a', created_at: 1, tags: [], content: '', sig: '' }) as NostrEvent
  const pool = (
    emit: (o: { next: (e: unknown) => void; error: (e: unknown) => void; complete: () => void }) => void,
  ) => {
    const asked: unknown[] = []
    return {
      asked,
      request: (_r: string[], f: object) => (
        asked.push(f),
        { subscribe: (o: object) => (emit(o as never), { unsubscribe() {} }) }
      ),
    }
  }
  it('asks for the chosen monitors since the snapshot, keeps verified events once', async () => {
    const p = pool((o) => {
      o.next(ev('1'))
      o.next(ev('1'))
      o.next(ev('bad'))
      o.next({ kind: 1 })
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
  it('an error with nothing received fails the slot; a timeout resolves with what arrived', async () => {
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
    ).resolves.toEqual([])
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
