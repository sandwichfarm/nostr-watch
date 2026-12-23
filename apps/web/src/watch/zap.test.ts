import { bech32 } from '@scure/base'
import { getPublicKey, verifyEvent } from 'nostr-tools/pure'
import { validateZapRequest } from 'nostr-tools/nip57'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fixtureInvoice } from '../../tests/fixtures/zap.ts'
import { fetchRemote } from '../security/remote-fetch.ts'
import { requestInvoice } from './zap.ts'

vi.mock('../security/remote-fetch.ts', () => ({ fetchRemote: vi.fn() }))

const fetch = vi.mocked(fetchRemote)
const recipient = {
  pubkey: getPublicKey(new Uint8Array(32).fill(4)),
  address: 'operator+tag@payments.example',
}
const nostrPubkey = getPublicKey(new Uint8Array(32).fill(5))
const metadata =
  '[ ["text/plain", "Support the operator"], ["text/identifier", "operator+tag@payments.example"] ]'
const callback = 'https://invoice.example/pay?token=token123&amount=1&nostr=stale&lnurl=stale'
const data = { tag: 'payRequest', minSendable: 1_000, maxSendable: 100_000, metadata, callback }
const relays = [
  'WSS://Relay.Example:443/',
  'wss://relay.example',
  'wss://other.example/receipt',
  'wss://127.0.0.1',
  'wss://intranet',
  'wss://bad.example:99999',
  'wss://alice:secret@relay.example',
  'https://invalid.example',
]
const signal = () => new AbortController().signal
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const endpoint = 'https://payments.example/.well-known/lnurlp/operator%2Btag'

beforeEach(() => {
  fetch.mockReset()
})

describe('watch Lightning invoices', () => {
  it('requests a NIP-57 profile invoice using a fresh anonymous signed request and public receipt relays', async () => {
    const signers: string[] = []
    const request = async () => {
      fetch.mockResolvedValueOnce(reply({ ...data, allowsNostr: true, nostrPubkey }))
      fetch.mockImplementationOnce(async (input, init) => {
        const url = new URL(String(input))
        expect(url.origin + url.pathname).toBe('https://invoice.example/pay')
        expect(url.searchParams.get('token')).toBe('token123')
        expect(url.searchParams.getAll('amount')).toEqual(['21000'])
        const nostr = url.searchParams.get('nostr')!
        const lnurl = url.searchParams.get('lnurl')!
        const decoded = bech32.decode(lnurl, 1024)
        expect(decoded.prefix).toBe('lnurl')
        expect(new TextDecoder().decode(bech32.fromWords(decoded.words))).toBe(endpoint)
        const event = JSON.parse(nostr)
        expect(validateZapRequest(nostr)).toBeNull()
        expect(verifyEvent(event)).toBe(true)
        expect(event.kind).toBe(9734)
        expect(event.content).toBe('')
        expect(event.pubkey).not.toBe(recipient.pubkey)
        expect(event.tags).toEqual([
          ['p', recipient.pubkey],
          ['amount', '21000'],
          ['relays', 'wss://relay.example', 'wss://other.example/receipt'],
          ['lnurl', lnurl],
          ['anon'],
        ])
        signers.push(event.pubkey)
        expect(init?.signal).toBeDefined()
        const pr = await fixtureInvoice({ sats: 21, description: nostr })
        return reply({ pr, routes: [] })
      })
      const response = await requestInvoice(recipient, 21, relays, signal())
      expect(response.zap).toBe(true)
      expect(response.invoice).toMatch(/^lnbc/)
    }
    await request()
    await request()
    expect(fetch).toHaveBeenCalledTimes(4)
    expect(String(fetch.mock.calls[0]?.[0])).toBe(endpoint)
    expect(fetch.mock.calls[0]?.[1]?.headers).toEqual({ accept: 'application/json' })
    expect(signers[0]).not.toBe(signers[1])
  })

  it('requests ordinary LNURL-pay where Nostr is unsupported, verifying the exact raw metadata hash', async () => {
    const invoice = (await fixtureInvoice({ sats: 21, description: metadata, payee: true })).toUpperCase()
    fetch.mockResolvedValueOnce(reply({ ...data, allowsNostr: false }))
    fetch.mockResolvedValueOnce(reply({ pr: invoice }))
    expect(await requestInvoice(recipient, 21, [], signal())).toEqual({ invoice, zap: false })
    const url = new URL(String(fetch.mock.calls[1]?.[0]))
    expect(url.searchParams.get('amount')).toBe('21000')
    expect(url.searchParams.get('token')).toBe('token123')
    expect(url.searchParams.has('nostr')).toBe(false)
    expect(url.searchParams.has('lnurl')).toBe(false)
  })

  it.each([0, -1, 0.1, NaN, Infinity, Number.MAX_SAFE_INTEGER])(
    'rejects invalid sats %s before fetching',
    async (sats) => {
      await expect(requestInvoice(recipient, sats, relays, signal())).rejects.toThrow('positive whole number')
      expect(fetch).not.toHaveBeenCalled()
    },
  )

  it.each(['operator@localhost', 'https://evil.example', 'x@y@z.example', 'bad/user@payments.example'])(
    'rejects invalid address %s before fetching',
    async (address) => {
      await expect(requestInvoice({ ...recipient, address }, 21, relays, signal())).rejects.toThrow(
        'valid Lightning address',
      )
      expect(fetch).not.toHaveBeenCalled()
    },
  )

  it.each([
    'http://invoice.example/pay',
    'https://me:password@invoice.example/pay',
    'https://localhost/pay',
    'https://127.0.0.1/pay',
    'https://0x7f000001/pay',
    'https://[::1]/pay',
    'https://internal/pay',
    'https://server.local/pay',
    'https://invoice.example/pay#fragment',
    'https://invoice.example\\@evil.example/pay',
    '/relative',
  ])('rejects unsafe callbacks before submitting any request to them: %s', async (unsafeCallback) => {
    fetch.mockResolvedValueOnce(reply({ ...data, callback: unsafeCallback }))
    await expect(requestInvoice(recipient, 21, relays, signal())).rejects.toThrow('invalid HTTPS endpoint')
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it.each([
    { minSendable: '1000' },
    { minSendable: 0 },
    { minSendable: 200_000 },
    { maxSendable: Infinity },
    { tag: 'withdrawRequest' },
  ])('rejects invalid provider payment limits: %s', async (invalidData) => {
    fetch.mockResolvedValueOnce(reply({ ...data, ...invalidData }))
    await expect(requestInvoice(recipient, 21, relays, signal())).rejects.toThrow('invalid payment limits')
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('honors provider payment limits before creating an invoice', async () => {
    fetch.mockResolvedValueOnce(reply({ ...data, minSendable: 22_000 }))
    await expect(requestInvoice(recipient, 21, relays, signal())).rejects.toThrow('outside this recipient')
    fetch.mockResolvedValueOnce(reply({ ...data, maxSendable: 20_999 }))
    await expect(requestInvoice(recipient, 21, relays, signal())).rejects.toThrow('outside this recipient')
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('rejects an invalid advertised Nostr key or missing public receipt destinations', async () => {
    fetch.mockResolvedValueOnce(reply({ ...data, allowsNostr: true, nostrPubkey: 'f'.repeat(64) }))
    await expect(requestInvoice(recipient, 21, relays, signal())).rejects.toThrow('invalid zap public key')
    fetch.mockResolvedValueOnce(reply({ ...data, allowsNostr: true, nostrPubkey }))
    await expect(requestInvoice(recipient, 21, ['wss://localhost'], signal())).rejects.toThrow(
      'No public relay',
    )
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it.each([undefined, '{}', '[["text/identifier","name@example.com"]]', '[["text/plain",1]]', 'not json'])(
    'rejects unusable ordinary payment metadata: %s',
    async (invalidMetadata) => {
      fetch.mockResolvedValueOnce(reply({ ...data, metadata: invalidMetadata }))
      await expect(requestInvoice(recipient, 21, relays, signal())).rejects.toThrow(
        'invalid payment metadata',
      )
      expect(fetch).toHaveBeenCalledTimes(1)
    },
  )

  it('rejects a provider error with local text and never exposes provider-supplied reason strings', async () => {
    const hostile = '<img src=x onerror=alert(1)>'
    fetch.mockResolvedValueOnce(reply({ status: 'ERROR', reason: hostile }))
    await expect(requestInvoice(recipient, 21, relays, signal())).rejects.toThrow(
      'provider declined the request',
    )
    fetch.mockRejectedValueOnce(new Error(hostile))
    await expect(requestInvoice(recipient, 21, relays, signal())).rejects.toThrow(
      'Could not contact the payment provider',
    )
    fetch.mockResolvedValueOnce(reply(data, 500))
    await expect(requestInvoice(recipient, 21, relays, signal())).rejects.toThrow(
      'provider could not complete the request',
    )
    fetch.mockResolvedValueOnce(reply([]))
    await expect(requestInvoice(recipient, 21, relays, signal())).rejects.toThrow('invalid response')
  })

  it('rejects mismatched amount, network, description hash and expiry', async () => {
    const invalid = [
      { invoice: await fixtureInvoice({ sats: 22, description: metadata }), error: 'selected amount' },
      {
        invoice: await fixtureInvoice({ sats: 21, description: metadata, network: 'tb' }),
        error: 'invalid Bitcoin Lightning invoice',
      },
      {
        invoice: await fixtureInvoice({ sats: 21, description: JSON.stringify(JSON.parse(metadata)) }),
        error: 'does not match the payment request',
      },
      {
        invoice: await fixtureInvoice({ sats: 21, description: metadata, timestamp: 1, expiry: 1 }),
        error: 'expired',
      },
      {
        invoice: await fixtureInvoice({ sats: 21, description: metadata, expiry: 0 }),
        error: 'invalid Lightning invoice',
      },
    ]
    for (const { invoice, error } of invalid) {
      fetch.mockResolvedValueOnce(reply(data))
      fetch.mockResolvedValueOnce(reply({ pr: invoice }))
      await expect(requestInvoice(recipient, 21, relays, signal())).rejects.toThrow(error)
    }
  })

  it('rejects a zap invoice that commits to LNURL metadata instead of the signed request', async () => {
    fetch.mockResolvedValueOnce(reply({ ...data, allowsNostr: true, nostrPubkey }))
    fetch.mockResolvedValueOnce(reply({ pr: await fixtureInvoice({ sats: 21, description: metadata }) }))
    await expect(requestInvoice(recipient, 21, relays, signal())).rejects.toThrow(
      'does not match the payment request',
    )
  })

  it('rejects malformed, corrupted and wrong-signature invoices even with a recomputed checksum', async () => {
    const valid = await fixtureInvoice({ sats: 21, description: metadata, payee: true })
    const { prefix, words } = bech32.decode(valid, 16_384)
    // Keep the signed payload and replace the first signature word, then regenerate the bech32 checksum.
    words[words.length - 104] = (words[words.length - 104]! + 1) % 32
    const invalid = ['lightning:' + valid, valid.slice(0, -1), bech32.encode(prefix, words, 16_384), null]
    for (const invoice of invalid) {
      fetch.mockResolvedValueOnce(reply(data))
      fetch.mockResolvedValueOnce(reply({ pr: invoice }))
      await expect(requestInvoice(recipient, 21, relays, signal())).rejects.toThrow(
        /invalid.*Lightning invoice/,
      )
    }
  })

  it('stops cleanly before discovery or after a canceled request, including an uncooperative response', async () => {
    const controller = new AbortController()
    controller.abort(new Error('private cancellation reason'))
    await expect(requestInvoice(recipient, 21, relays, controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    })
    expect(fetch).not.toHaveBeenCalled()
    const active = new AbortController()
    fetch.mockResolvedValueOnce(reply(data))
    fetch.mockImplementationOnce(async () => {
      active.abort()
      return reply({ pr: await fixtureInvoice({ sats: 21, description: metadata }) })
    })
    await expect(requestInvoice(recipient, 21, relays, active.signal)).rejects.toMatchObject({
      name: 'AbortError',
    })
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
