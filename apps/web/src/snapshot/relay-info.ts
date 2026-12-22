// Relay details beyond the core row, derived from a 30166 report's NIP-11 content (NIP-66 carries the relay's
// information document as the event content) and tags. These back the relays table's extra columns (the old
// GUI's column set). Every field is optional and sparse: a relay that does not publish a value has no key.
import type { RelayInfo } from './schema.ts'

const HEX64 = /^[0-9a-f]{64}$/
const int = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= Number.MAX_SAFE_INTEGER ? v : undefined
const obj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
const url = (v: unknown) => typeof v === 'string' && /^https?:\/\/\S+$/i.test(v.trim())

/** NIP-11 limitation keys → the snapshot's short keys */
export const LIMITS = {
  max_subscriptions: 'subs',
  max_filters: 'filters',
  max_limit: 'limit',
  max_subid_length: 'subid',
  max_event_tags: 'tags',
  max_content_length: 'content',
  max_message_length: 'message',
  min_pow_difficulty: 'pow',
  created_at_lower_limit: 'lower',
  created_at_upper_limit: 'upper',
} as const
export type LimitKey = (typeof LIMITS)[keyof typeof LIMITS]

/** The cheapest fee of a kind, as "<amount> <unit>" (NIP-11 fees: [{ amount, unit, period?, kinds? }]) */
function fee(v: unknown): string | undefined {
  if (!Array.isArray(v)) return undefined
  const xs = v
    .map(obj)
    .filter((f): f is Record<string, unknown> => !!f && int(f.amount) !== undefined)
    .map((f) => ({ amount: int(f.amount)!, unit: typeof f.unit === 'string' ? f.unit.slice(0, 8) : 'msats' }))
    .sort((a, b) => a.amount - b.amount)
  return xs.length ? `${xs[0]!.amount} ${xs[0]!.unit}` : undefined
}

/**
 * Problems in a NIP-11 document, counted against the fields NIP-11 types (strings, the supported_nips integer
 * array, the limitation and fees objects, a hex pubkey). A short, honest check: it does not judge content.
 */
export function nip11Problems(info: Record<string, unknown>): number {
  let n = 0
  for (const k of ['name', 'description', 'contact', 'software', 'version', 'icon', 'banner'])
    if (k in info && typeof info[k] !== 'string') n++
  if ('supported_nips' in info) {
    const s = info.supported_nips
    if (!Array.isArray(s) || s.some((x) => !Number.isInteger(x))) n++
  }
  if ('pubkey' in info && !(typeof info.pubkey === 'string' && HEX64.test(info.pubkey))) n++
  if ('limitation' in info && !obj(info.limitation)) n++
  if ('fees' in info && !obj(info.fees)) n++
  for (const k of ['icon', 'banner']) if (typeof info[k] === 'string' && !url(info[k])) n++
  return n
}

/** Details from the newest report's NIP-11 content (`info`, `{}` when absent or malformed) and its geohash. */
export function relayInfo(
  info: Record<string, unknown>,
  hasContent: boolean,
  geohash: string | null,
): RelayInfo {
  const out: RelayInfo = { nip11: hasContent }
  if (!hasContent) {
    if (geohash) out.geohash = geohash.slice(0, 12)
    return out
  }
  out.errors = nip11Problems(info)
  if (url(info.icon)) out.icon = true
  if (url(info.banner)) out.banner = true
  if (Array.isArray(info.retention) && info.retention.length) out.retention = true
  if ('pubkey' in info) out.opValid = typeof info.pubkey === 'string' && HEX64.test(info.pubkey)
  const lim = obj(info.limitation)
  if (lim) {
    const limits: Partial<Record<LimitKey, number>> = {}
    for (const [k, short] of Object.entries(LIMITS)) {
      const v = int(lim[k])
      if (v !== undefined) limits[short] = v
    }
    if (Object.keys(limits).length) out.limits = limits
  }
  const fees = obj(info.fees)
  if (fees) {
    const f: NonNullable<RelayInfo['fees']> = {}
    for (const k of ['admission', 'subscription', 'publication'] as const) {
      const v = fee(fees[k])
      if (v) f[k] = v
    }
    if (Object.keys(f).length) out.fees = f
  }
  if (geohash) out.geohash = geohash.slice(0, 12)
  return out
}

/** An image URL worth copying: plain http(s), no whitespace, at most 1024 characters. */
export const imageUrl = (v: unknown): string | undefined =>
  url(v) && (v as string).trim().length <= 1024 ? (v as string).trim() : undefined

/** The NIP-11 `icon` and `banner` URLs worth copying. */
export function relayMedia(info: Record<string, unknown>): { icon?: string; banner?: string } | undefined {
  const out: { icon?: string; banner?: string } = {}
  for (const k of ['icon', 'banner'] as const) {
    const v = imageUrl(info[k])
    if (v) out[k] = v
  }
  return out.icon || out.banner ? out : undefined
}
