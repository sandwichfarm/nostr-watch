import { afterEach, describe, expect, it, vi } from 'vitest'
import { verifyNip05 } from './nip05-verify'
import {
  Nip11FetchError,
  fetchRelayInformation,
  relayUrlToNip11HttpUrl,
  serializeNip11FetchError,
} from './nip11-fetch'
import { createRemoteFetch } from './remote-fetch'

const PK = 'c'.repeat(64)

describe('nip11 policy edges', () => {
  it('rejects credentials and non-ws schemes', () => {
    expect(() => relayUrlToNip11HttpUrl('wss://u:p@relay.example')).toThrow(Nip11FetchError)
    expect(() => relayUrlToNip11HttpUrl('https://relay.example')).toThrow(/ws: or wss:/)
    expect(() => relayUrlToNip11HttpUrl('not a url')).toThrow(/Invalid relay URL/)
    expect(relayUrlToNip11HttpUrl('ws://relay.example/#x')).toBe('http://relay.example/')
  })
  it('maps responses to typed errors', async () => {
    const run = (res: Response | (() => never)) =>
      fetchRelayInformation('wss://relay.example', {
        fetchImpl: async () => (typeof res === 'function' ? res() : res),
      })
    await expect(run(new Response('x', { status: 404 }))).rejects.toMatchObject({
      code: 'http-error',
      status: 404,
    })
    const noType = new Response('[1]')
    noType.headers.delete('content-type')
    await expect(run(noType)).rejects.toMatchObject({ code: 'invalid-content-type' })
    await expect(
      run(new Response('[1]', { headers: { 'content-type': 'application/json' } })),
    ).rejects.toMatchObject({ code: 'invalid-response' })
    await expect(
      run(new Response('{bad', { headers: { 'content-type': 'application/json' } })),
    ).rejects.toMatchObject({ code: 'invalid-json' })
    await expect(
      run(() => {
        throw 'boom' as never
      }),
    ).rejects.toMatchObject({ code: 'fetch-failed' })
  })
  it('serialises errors', () => {
    expect(serializeNip11FetchError(new Nip11FetchError('http-error', 'x', 500))).toEqual({
      code: 'http-error',
      message: 'x',
      status: 500,
    })
    expect(serializeNip11FetchError(new Nip11FetchError('timeout', 't'))).toEqual({
      code: 'timeout',
      message: 't',
    })
    expect(serializeNip11FetchError(new Error('e'))).toEqual({ code: 'fetch-failed', message: 'e' })
    expect(serializeNip11FetchError('s')).toEqual({ code: 'fetch-failed', message: 's' })
  })
})

describe('nip05 edges', () => {
  it('rejects malformed identifiers and falls back to _', async () => {
    expect(await verifyNip05(PK, 'not an id')).toBe(false)
    const seen: string[] = []
    const f = async (u: RequestInfo | URL) => {
      seen.push(String(u))
      return new Response(JSON.stringify({ names: { _: PK } }), {
        headers: { 'content-type': 'application/nostr+json; charset=utf-8' },
      })
    }
    expect(await verifyNip05(PK, 'example.com', { fetchImpl: f, timeoutMs: 1000, maxBodyBytes: 1000 })).toBe(
      true,
    )
    expect(seen[0]).toBe('https://example.com/.well-known/nostr.json?name=_')
    expect(
      await verifyNip05(PK, 'bob@example.com', {
        fetchImpl: async () => new Response('{}', { status: 404 }),
      }),
    ).toBe(false)
  })
})

describe('abort without DOMException', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('still raises an AbortError', async () => {
    vi.stubGlobal('DOMException', undefined)
    const ac = new AbortController()
    ac.abort()
    const container = {
      register: async () => ({}),
      ready: Promise.resolve({ active: { postMessage() {} } }),
    } as unknown as ServiceWorkerContainer
    await expect(
      createRemoteFetch({ serviceWorkerContainer: container })('https://example.com/', { signal: ac.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' })
  })
})
