import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'

/** Parity item 15, worker side: public/remote-fetch-service-worker.js (ported verbatim from apps/gui). */
const SRC = readFileSync('public/remote-fetch-service-worker.js', 'utf8')
const MSG = 'nostr-watch:remote-fetch:v1'

function load(fetchImpl: (url: URL, init: RequestInit) => Promise<Response>) {
  const handlers: Record<string, (e: unknown) => void> = {}
  const self = {
    addEventListener: (t: string, h: (e: unknown) => void) => (handlers[t] = h),
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn() },
  }
  const fetchSpy = vi.fn(fetchImpl)
  runInNewContext(SRC, {
    self,
    fetch: fetchSpy,
    URL,
    Headers,
    AbortController,
    setTimeout,
    clearTimeout,
    Uint8Array,
    ArrayBuffer,
    Response,
    TextEncoder,
    Math,
    Number,
    Array,
    Error,
    Promise,
  })
  const send = async (req: Record<string, unknown>) => {
    let wait: Promise<unknown> = Promise.resolve()
    const port = { postMessage: vi.fn() }
    handlers.message!({
      data: { type: MSG, requestId: 'r1', ...req },
      ports: [port],
      waitUntil: (p: Promise<unknown>) => (wait = p),
    })
    await wait
    return port.postMessage.mock.calls[0]?.[0] as {
      ok: boolean
      error?: { message: string }
      response?: { status: number }
    }
  }
  return { send, fetchSpy }
}

describe('remote-fetch service worker', () => {
  it('fetches public http(s) with the strict policy', async () => {
    const { send, fetchSpy } = load(async () => new Response('{"a":1}', { status: 200 }))
    const m = await send({ url: 'https://relay.example/', accept: 'application/nostr+json' })
    expect(m.ok).toBe(true)
    const init = fetchSpy.mock.calls[0]![1]
    expect(init).toMatchObject({
      method: 'GET',
      redirect: 'error',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
    })
  })
  it.each([
    'javascript:alert(1)',
    'file:///etc/passwd',
    'http://127.0.0.1/',
    'http://192.168.1.1/',
    'http://localhost/',
    'http://[::1]/',
  ])('blocks %s', async (url) => {
    const { send, fetchSpy } = load(async () => new Response('x'))
    const m = await send({ url })
    expect(m.ok).toBe(false)
    expect(fetchSpy).not.toHaveBeenCalled()
  })
  it('rejects redirected responses and oversize bodies', async () => {
    const redirected = Object.defineProperty(new Response('x'), 'redirected', { value: true })
    expect((await load(async () => redirected).send({ url: 'https://a.example/' })).ok).toBe(false)
    const big = new Response(new Uint8Array(1024 * 1024 + 10))
    expect((await load(async () => big).send({ url: 'https://a.example/' })).ok).toBe(false)
  })
  it('ignores foreign messages', async () => {
    const { fetchSpy } = load(async () => new Response('x'))
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})
