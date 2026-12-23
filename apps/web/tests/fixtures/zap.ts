import { bech32 } from '@scure/base'
import { secp256k1 } from '@noble/curves/secp256k1.js'

interface Options {
  sats: number
  description: string
  timestamp?: number
  expiry?: number
  network?: 'bc' | 'tb'
  payee?: boolean
}

function words(value: number, length: number): number[] {
  return Array.from({ length }, (_, i) => Math.floor(value / 32 ** (length - 1 - i)) % 32)
}

function field(tag: number, data: number[]): number[] {
  return [tag, ...words(data.length, 2), ...data]
}

/** Synthetic BOLT11 for mocked LNURL endpoints. The key, preimage and payment secret are test-only. */
export async function fixtureInvoice({
  sats,
  description,
  timestamp = Math.floor(Date.now() / 1000),
  expiry = 3600,
  network = 'bc',
  payee = false,
}: Options): Promise<string> {
  const secretKey = Uint8Array.from({ length: 32 }, () => 1)
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(description)))
  const paymentHash = new Uint8Array(
    await crypto.subtle.digest(
      'SHA-256',
      Uint8Array.from({ length: 32 }, () => 2),
    ),
  )
  const paymentSecret = Uint8Array.from({ length: 32 }, () => 3)
  const prefix = 'ln' + network + sats * 10 + 'n'
  const data = [
    ...words(timestamp, 7),
    ...field(1, bech32.toWords(paymentHash)),
    ...field(16, bech32.toWords(paymentSecret)),
    ...field(23, bech32.toWords(hash)),
    ...field(6, words(expiry, Math.max(1, Math.ceil(Math.log2(expiry + 1) / 5)))),
    ...(payee ? field(19, bech32.toWords(secp256k1.getPublicKey(secretKey))) : []),
  ]
  const padded = [...data, ...Array<number>((8 - (data.length % 8)) % 8).fill(0)]
  const bytes = bech32.fromWords(padded).slice(0, Math.ceil((data.length * 5) / 8))
  const hrp = new TextEncoder().encode(prefix)
  const message = new Uint8Array(hrp.length + bytes.length)
  message.set(hrp)
  message.set(bytes, hrp.length)
  const recovered = secp256k1.sign(message, secretKey, { format: 'recovered' })
  const signature = new Uint8Array(65)
  signature.set(recovered.slice(1))
  signature[64] = recovered[0]!
  return bech32.encode(prefix, [...data, ...bech32.toWords(signature)], 16_384)
}
