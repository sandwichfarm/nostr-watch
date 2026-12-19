import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchJsonResource } from './fetch-json'
import { verifyNip05, verifyNip05Isolated } from './nip05-verify'
import { createRemoteFetch } from './remote-fetch'
import { readResponseBodyWithLimit } from './response-body'

const tooLarge = () => new Error('too large')
const stream = (...chunks: (Uint8Array | undefined)[]) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      for (const ch of chunks) c.enqueue(ch as Uint8Array)
      c.close()
    },
  })
const enc = (s: string) => new TextEncoder().encode(s)

describe('readResponseBodyWithLimit', () => {
  it('rejects by content-length before reading', async () => {
    const r = new Response('x', { headers: { 'content-length': '999' } })
    await expect(readResponseBodyWithLimit(r, 10, tooLarge)).rejects.toThrow('too large')
  })
  it('reads a streamed body and enforces the limit while streaming', async () => {
    expect(await readResponseBodyWithLimit(new Response(stream(enc('ab'), enc('cd'))), 10, tooLarge)).toBe(
      'abcd',
    )
    await expect(
      readResponseBodyWithLimit(new Response(stream(enc('abcdef'), enc('ghijkl'))), 8, tooLarge),
    ).rejects.toThrow()
  })
  it('handles a body-less response', async () => {
    const r = { headers: new Headers(), body: null, text: async () => 'hello' } as unknown as Response
    expect(await readResponseBodyWithLimit(r, 10, tooLarge)).toBe('hello')
    const big = {
      headers: new Headers(),
      body: null,
      text: async () => 'x'.repeat(20),
    } as unknown as Response
    await expect(readResponseBodyWithLimit(big, 10, tooLarge)).rejects.toThrow()
  })
})

describe('fetchJsonResource', () => {
  it('returns null on redirect, error status and thrown fetch', async () => {
    expect(
      await fetchJsonResource('https://x/', { fetchImpl: async () => new Response('{}', { status: 500 }) }),
    ).toBeNull()
    const redirected = Object.assign(new Response('{}'), {})
    Object.defineProperty(redirected, 'redirected', { value: true })
    expect(await fetchJsonResource('https://x/', { fetchImpl: async () => redirected })).toBeNull()
    expect(
      await fetchJsonResource('https://x/', {
        timeoutMs: 0,
        fetchImpl: async () => {
          throw new Error('x')
        },
      }),
    ).toBeNull()
    expect(
      await fetchJsonResource<{ a: number }>('https://x/', {
        timeoutMs: NaN,
        fetchImpl: async () => new Response('{"a":1}'),
      }),
    ).toEqual({ a: 1 })
  })
})

describe('verifyNip05 edge cases', () => {
  const PK = 'b'.repeat(64)
  it('rejects non-json content types and oversize bodies', async () => {
    const html = async () => new Response('{}', { headers: { 'content-type': 'text/html' } })
    expect(await verifyNip05(PK, 'bob@example.com', { fetchImpl: html })).toBe(false)
    const big = async () => new Response(`{"names":{"bob":"${PK}"},"pad":"${'x'.repeat(200_000)}"}`)
    expect(await verifyNip05(PK, 'bob@example.com', { fetchImpl: big })).toBe(false)
  })
  it('accepts a matching name', async () => {
    const ok = async () =>
      new Response(JSON.stringify({ names: { bob: PK } }), {
        headers: { 'content-type': 'application/json' },
      })
    expect(await verifyNip05(PK, 'bob@example.com', { fetchImpl: ok })).toBe(true)
  })
  it('the isolated variant fails closed without a service worker', async () => {
    expect(await verifyNip05Isolated(PK, 'bob@example.com')).toBe(false)
  })
})

type Listener = (e: MessageEvent) => void
function fakeEnv(reply: (msg: Record<string, unknown>) => unknown, opts: { activeOnReady?: boolean } = {}) {
  const worker = {
    postMessage: vi.fn((msg: Record<string, unknown>, [port]: [{ postMessage: (d: unknown) => void }]) => {
      const out = reply(msg)
      if (out !== undefined) queueMicrotask(() => port.postMessage(out))
    }),
  }
  const container = {
    register: vi.fn(async () => ({ active: opts.activeOnReady === false ? worker : null })),
    ready: Promise.resolve({ active: opts.activeOnReady === false ? null : worker }),
  } as unknown as ServiceWorkerContainer
  const createMessageChannel = () => {
    let onmessage: Listener | null = null
    const port1 = {
      set onmessage(fn: Listener) {
        onmessage = fn
      },
      close: vi.fn(),
    }
    const port2 = { postMessage: (data: unknown) => onmessage?.({ data } as MessageEvent) }
    return { port1, port2 } as unknown as MessageChannel
  }
  return {
    worker,
    env: { serviceWorkerContainer: container, createMessageChannel, createRequestId: () => 'req-1' },
  }
}

describe('remote fetch broker client', () => {
  afterEach(() => vi.useRealTimers())
  it('returns the brokered response', async () => {
    const { env, worker } = fakeEnv(() => ({
      requestId: 'req-1',
      ok: true,
      response: {
        body: enc('{"ok":1}').buffer,
        headers: [['content-type', 'application/json']],
        status: 200,
        statusText: 'OK',
      },
    }))
    const f = createRemoteFetch(env)
    const res = await f('https://example.com/.well-known/nostr.json?name=bob', {
      headers: { accept: 'application/json' },
    })
    expect(await res.json()).toEqual({ ok: 1 })
    const msg = worker.postMessage.mock.calls[0]![0]
    expect(msg).toMatchObject({
      type: 'nostr-watch:remote-fetch:v1',
      accept: 'application/json',
      maxBodyBytes: 1048576,
    })
    await f(new URL('https://example.com/a'))
    await f(new Request('https://example.com/b'))
    expect(worker.postMessage).toHaveBeenCalledTimes(3)
  })
  it('surfaces broker errors and ignores foreign replies', async () => {
    const { env } = fakeEnv(() => ({
      requestId: 'req-1',
      ok: false,
      error: { name: 'TypeError', message: 'redirect rejected' },
    }))
    await expect(createRemoteFetch(env)('https://example.com/')).rejects.toThrow('redirect rejected')
  })
  it('uses registration.active when ready has none', async () => {
    const { env } = fakeEnv(
      () => ({
        requestId: 'req-1',
        ok: true,
        response: { body: enc('x').buffer, headers: [], status: 200, statusText: '' },
      }),
      { activeOnReady: false },
    )
    expect(await (await createRemoteFetch(env)('https://example.com/')).text()).toBe('x')
  })
  it('rejects non-GET, local and non-http requests, and aborts', async () => {
    const { env } = fakeEnv(() => undefined)
    const f = createRemoteFetch(env)
    await expect(f('https://example.com/', { method: 'POST' })).rejects.toThrow('GET')
    await expect(f('http://10.0.0.1/')).rejects.toThrow('local')
    await expect(f('ftp://example.com/')).rejects.toThrow('HTTP')
    const ac = new AbortController()
    ac.abort()
    await expect(f('https://example.com/', { signal: ac.signal })).rejects.toThrow('Aborted')
    const ac2 = new AbortController()
    const p = f('https://example.com/', { signal: ac2.signal })
    setTimeout(() => ac2.abort(), 5)
    await expect(p).rejects.toThrow('Aborted')
  })
  it('times out and retries registration after a failure', async () => {
    vi.useFakeTimers()
    const { env } = fakeEnv(() => undefined)
    const p = createRemoteFetch(env)('https://example.com/')
    const assertion = expect(p).rejects.toThrow('timed out')
    await vi.advanceTimersByTimeAsync(36_000)
    await assertion
    const broken = {
      register: vi.fn(async () => {
        throw new Error('no sw')
      }),
      ready: Promise.resolve({}),
    } as unknown as ServiceWorkerContainer
    const f = createRemoteFetch({ serviceWorkerContainer: broken })
    await expect(f('https://example.com/')).rejects.toThrow('no sw')
    await expect(f('https://example.com/')).rejects.toThrow('no sw')
    expect(broken.register).toHaveBeenCalledTimes(2)
  })
  it('fails when no service worker container exists', async () => {
    await expect(createRemoteFetch({})('https://example.com/')).rejects.toThrow('unavailable')
  })
})
