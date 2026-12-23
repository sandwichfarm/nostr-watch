import { bech32, hex } from '@scure/base'
import { schnorr, secp256k1 } from '@noble/curves/secp256k1.js'
import { decode } from 'light-bolt11-decoder'
import { makeZapRequest } from 'nostr-tools/nip57'
import { finalizeEvent, generateSecretKey } from 'nostr-tools/pure'
import { lightningAddress } from '../domain/lightning-address.ts'
import { normalizeRelayUrl } from '../domain/relay-path.ts'
import { isLocalNetworkUrl } from '../security/network.ts'
import { fetchRemote } from '../security/remote-fetch.ts'

class InvoiceError extends Error {}

function fail(message: string): never {
  throw new InvoiceError(message)
}

function checkAbort(signal: AbortSignal) {
  if (signal.aborted) throw new DOMException('Request canceled.', 'AbortError')
}

function publicHost(url: URL): boolean {
  return (url.hostname.includes('.') || url.hostname.startsWith('[')) && !isLocalNetworkUrl(url)
}

function paymentUrl(value: unknown): URL {
  if (typeof value !== 'string' || !/^https:\/\//i.test(value) || /[\s\\]/.test(value)) {
    return fail('The payment provider supplied an invalid HTTPS endpoint.')
  }
  try {
    const url = new URL(value)
    if (url.protocol === 'https:' && !url.username && !url.password && !url.hash && publicHost(url))
      return url
  } catch {
    // Invalid URL or destination.
  }
  return fail('The payment provider supplied an invalid HTTPS endpoint.')
}

function isPubkey(value: unknown): value is string {
  if (typeof value !== 'string' || !/^[0-9a-f]{64}$/.test(value)) return false
  try {
    schnorr.utils.lift_x(BigInt('0x' + value))
    return true
  } catch {
    return false
  }
}

async function json(url: URL, signal: AbortSignal): Promise<Record<string, unknown>> {
  checkAbort(signal)
  try {
    const response = await fetchRemote(url, { signal, headers: { accept: 'application/json' } })
    if (!response.ok) return fail('The payment provider could not complete the request.')
    const result: unknown = await response.json()
    checkAbort(signal)
    if (result && typeof result === 'object' && !Array.isArray(result)) {
      const body = result as Record<string, unknown>
      if (body.status === 'ERROR') return fail('The payment provider declined the request.')
      return body
    }
    return fail('The payment provider returned an invalid response.')
  } catch (error) {
    checkAbort(signal)
    if (error instanceof InvoiceError) throw error
    return fail('Could not contact the payment provider.')
  }
}

function metadata(value: unknown): string {
  if (typeof value === 'string') {
    try {
      const entries: unknown = JSON.parse(value)
      if (
        Array.isArray(entries) &&
        entries.every((item) => Array.isArray(item) && typeof item[0] === 'string') &&
        entries.some(([type, text]) => type === 'text/plain' && typeof text === 'string')
      ) {
        // LUD-06 commits the invoice to the original metadata string, including whitespace.
        return value
      }
    } catch {
      // Invalid LNURL metadata.
    }
  }
  return fail('The payment provider returned invalid payment metadata.')
}

function receiptRelays(relays: string[]): string[] {
  return [
    ...new Set(
      relays
        .map(normalizeRelayUrl)
        .filter(
          (relay): relay is string => !!relay && !isLocalNetworkUrl(relay) && publicHost(new URL(relay)),
        ),
    ),
  ]
}

function signedZap(pubkey: string, amount: number, relays: string[], lnurl: string): string {
  const destinations = receiptRelays(relays)
  if (!destinations.length) return fail('No public relay is available for the zap receipt.')
  const event = makeZapRequest({ pubkey, amount, relays: destinations })
  event.tags.push(['lnurl', lnurl], ['anon'])
  const secret = generateSecretKey()
  try {
    return JSON.stringify(finalizeEvent(event, secret))
  } finally {
    secret.fill(0)
  }
}

type InvoiceSection = { name: string; value?: unknown }
const MAX_INVOICE_LENGTH = 16_384

/**
 * BOLT11 signs the human-readable prefix followed by the data bits without
 * the trailing compact signature. Noble handles ECDSA verification/recovery.
 */
function checkSignature(invoice: string, payee: unknown): boolean {
  const { prefix, words } = bech32.decode(invoice, MAX_INVOICE_LENGTH)
  const data = words.slice(0, -104)
  const compact = bech32.fromWords(words.slice(-104))
  if (compact.length !== 65 || compact[64]! > 3 || data.length < 7) return false
  // Pad to a byte boundary; the original bech32 words need not end on one.
  const padded = [...data, ...Array<number>((8 - (data.length % 8)) % 8).fill(0)]
  const bytes = bech32.fromWords(padded).slice(0, Math.ceil((data.length * 5) / 8))
  const hrp = new TextEncoder().encode(prefix)
  const message = new Uint8Array(hrp.length + bytes.length)
  message.set(hrp)
  message.set(bytes, hrp.length)
  const signature = compact.slice(0, 64)
  if (payee !== undefined) {
    return (
      typeof payee === 'string' &&
      /^(02|03)[0-9a-f]{64}$/.test(payee) &&
      secp256k1.verify(signature, message, hex.decode(payee))
    )
  }
  // BOLT11 puts the recovery byte last; Noble accepts it first.
  const recoverable = new Uint8Array(65)
  recoverable[0] = compact[64]!
  recoverable.set(signature, 1)
  const recovered = secp256k1.recoverPublicKey(recoverable, message)
  return secp256k1.verify(signature, message, recovered, { lowS: false })
}

async function validatedInvoice(invoice: unknown, amount: number, description: string): Promise<string> {
  if (
    typeof invoice !== 'string' ||
    invoice.length > MAX_INVOICE_LENGTH ||
    !/^lnbc[1-9]\d*[munp]?1/i.test(invoice)
  ) {
    return fail('The payment provider returned an invalid Bitcoin Lightning invoice.')
  }
  try {
    const decoded = decode(invoice)
    // The decoder includes description_hash and payee at runtime; its type union omits those tags.
    const all: InvoiceSection[] = decoded.sections
    const values = (name: string) => all.filter((section) => section.name === name)
    const single = (name: string): unknown => {
      const sections = values(name)
      if (sections.length > 1) return fail('The payment provider returned an invalid Lightning invoice.')
      return sections[0]?.value
    }
    if (single('amount') !== String(amount))
      return fail('The Lightning invoice amount does not match your selected amount.')
    const timestamp = single('timestamp')
    const expiry = single('expiry') ?? 3600
    const now = Math.floor(Date.now() / 1000)
    if (
      typeof timestamp !== 'number' ||
      typeof expiry !== 'number' ||
      !Number.isSafeInteger(timestamp) ||
      !Number.isSafeInteger(expiry) ||
      timestamp <= 0 ||
      expiry <= 0 ||
      !Number.isSafeInteger(timestamp + expiry)
    ) {
      return fail('The payment provider returned an invalid Lightning invoice.')
    }
    if (timestamp + expiry <= now) return fail('The Lightning invoice has expired.')
    const descriptionHash = hex.encode(
      new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(description))),
    )
    if (single('description_hash') !== descriptionHash || values('description').length)
      return fail('The Lightning invoice does not match the payment request.')
    const paymentHash = single('payment_hash')
    const paymentSecret = single('payment_secret')
    if (
      typeof paymentHash !== 'string' ||
      !/^[0-9a-f]{64}$/.test(paymentHash) ||
      typeof paymentSecret !== 'string' ||
      !/^[0-9a-f]{64}$/.test(paymentSecret) ||
      !checkSignature(invoice, single('payee'))
    ) {
      return fail('The payment provider returned an invalid Lightning invoice.')
    }
    return invoice
  } catch (error) {
    if (error instanceof InvoiceError) throw error
    return fail('The payment provider returned an invalid Lightning invoice.')
  }
}

/** Request an invoice only; the user completes the payment in their own wallet. */
export async function requestInvoice(
  recipient: { pubkey: string; address: string },
  sats: number,
  relays: string[],
  signal: AbortSignal,
): Promise<{ invoice: string; zap: boolean }> {
  checkAbort(signal)
  const address = lightningAddress(recipient.address)
  if (!address || !isPubkey(recipient.pubkey))
    return fail('The recipient has no valid Lightning address or public key.')
  const amount = sats * 1000
  if (!Number.isSafeInteger(sats) || sats <= 0 || !Number.isSafeInteger(amount))
    return fail('Enter a positive whole number of sats.')
  const [name, host] = address.split('@')
  const endpoint = paymentUrl(`https://${host}/.well-known/lnurlp/${encodeURIComponent(name!)}`)
  const data = await json(endpoint, signal)
  const { minSendable, maxSendable } = data
  if (
    data.tag !== 'payRequest' ||
    typeof minSendable !== 'number' ||
    typeof maxSendable !== 'number' ||
    !Number.isSafeInteger(minSendable) ||
    !Number.isSafeInteger(maxSendable) ||
    minSendable < 1 ||
    maxSendable < minSendable
  ) {
    return fail('The payment provider returned invalid payment limits.')
  }
  if (amount < minSendable || amount > maxSendable)
    return fail('The selected amount is outside this recipient’s payment limits.')
  const callback = paymentUrl(data.callback)
  callback.searchParams.set('amount', String(amount))
  callback.searchParams.delete('nostr')
  callback.searchParams.delete('lnurl')
  const zap = data.allowsNostr === true
  let description: string
  if (zap) {
    if (!isPubkey(data.nostrPubkey)) return fail('The payment provider returned an invalid zap public key.')
    const lnurl = bech32.encode('lnurl', bech32.toWords(new TextEncoder().encode(endpoint.href)), 1024)
    description = signedZap(recipient.pubkey, amount, relays, lnurl)
    callback.searchParams.set('nostr', description)
    callback.searchParams.set('lnurl', lnurl)
  } else {
    description = metadata(data.metadata)
  }
  const response = await json(callback, signal)
  const invoice = await validatedInvoice(response.pr, amount, description)
  checkAbort(signal)
  return { invoice, zap }
}
