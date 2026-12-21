// Each monitor's own facts about a relay, read from its own 30166 (tags first, then the NIP-11 document it put in
// the content), for the agreement tallies (domain/agreement.ts). Only what the report states: a fact it doesn't
// carry is absent, never guessed, so it is never compared.
import type { FactKey, FactValue } from '../domain/agreement.ts'
import type { RawEvent } from './schema.ts'

const HEX64 = /^[0-9a-f]{64}$/

const tags = (e: RawEvent, k: string): string[] =>
  e.tags.filter((t) => t[0] === k && typeof t[1] === 'string').map((t) => (t[1] as string).trim())
const labels = (e: RawEvent, ns: string): string[] =>
  e.tags
    .filter((t) => t[0] === 'l' && t[2] === ns && typeof t[1] === 'string')
    .map((t) => (t[1] as string).trim())
const int = (v: string | undefined): number | undefined => (v && /^\d+$/.test(v) ? Number(v) : undefined)
const text = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim() ? v.trim().toLowerCase().slice(0, 200) : undefined
/** a set as one comparable value: unique, sorted, comma-joined; undefined when empty */
const setOf = (xs: readonly (string | number | undefined)[]): string | undefined => {
  const s = [...new Set(xs.filter((x) => x !== undefined && x !== '').map(String))].sort()
  return s.length ? s.join(',') : undefined
}
/** sorted-key JSON of an object's scalar entries; undefined when it has none */
const canon = (o: unknown): string | undefined => {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return undefined
  const kv = Object.entries(o as Record<string, unknown>)
    .filter(
      ([, v]) => v !== null && (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string'),
    )
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return kv.length ? JSON.stringify(kv) : undefined
}
const fees = (o: unknown): string | undefined => {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return undefined
  const kinds = Object.entries(o as Record<string, unknown>)
    .filter(([, v]) => Array.isArray(v) && v.length)
    .map(([k, v]) => `${k}:${JSON.stringify((v as unknown[]).map(canon))}`)
    .sort()
  return kinds.length ? kinds.join(';') : undefined
}
const software = (v: string | undefined): string | undefined =>
  v
    ?.toLowerCase()
    .replace(/^git\+/, '')
    .replace(/\.git$/, '')
    .replace(/\/+$/, '') || undefined

function nip11(e: RawEvent): Record<string, unknown> {
  try {
    const c: unknown = e.content ? JSON.parse(e.content) : null
    return c && typeof c === 'object' && !Array.isArray(c) ? (c as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/** Requirements as stated: R tags (with their `!` negations) or else the NIP-11 limitation's own flags. */
function restrictions(e: RawEvent, lim: Record<string, unknown> | null): string | undefined {
  const r = setOf(tags(e, 'R').map((v) => v.toLowerCase()))
  if (r || !lim) return r
  const flag = (k: string, on: unknown) => (typeof on === 'boolean' ? (on ? k : `!${k}`) : undefined)
  const pow = typeof lim.min_pow_difficulty === 'number' ? lim.min_pow_difficulty > 0 : undefined
  return setOf([
    flag('auth', lim.auth_required),
    flag('payment', lim.payment_required),
    flag('pow', pow),
    flag('writes', lim.restricted_writes),
  ])
}

export function factsOf(e: RawEvent): Partial<Record<FactKey, FactValue>> {
  const info = nip11(e)
  const lim =
    info.limitation && typeof info.limitation === 'object' && !Array.isArray(info.limitation)
      ? (info.limitation as Record<string, unknown>)
      : null
  const ownerTag = tags(e, 'p').find((p) => HEX64.test(p))
  const nipTags = tags(e, 'N').map(int)
  const out: Partial<Record<FactKey, FactValue | undefined>> = {
    open: int(tags(e, 'rtt-open')[0]),
    read: int(tags(e, 'rtt-read')[0]),
    write: int(tags(e, 'rtt-write')[0]),
    owner: typeof info.pubkey === 'string' && HEX64.test(info.pubkey) ? info.pubkey : ownerTag,
    contact: text(info.contact),
    nips: setOf(nipTags.length ? nipTags : Array.isArray(info.supported_nips) ? info.supported_nips : []),
    restrictions: restrictions(e, lim),
    limits: canon(lim),
    fees: fees(info.fees),
    software: software(tags(e, 's')[0]) ?? software(text(info.software)),
    version: text(labels(e, 'nip11.version')[0]) ?? text(info.version),
    topics:
      setOf(tags(e, 't').map((t) => t.toLowerCase())) ?? setOf(Array.isArray(info.tags) ? info.tags : []),
    languages:
      setOf(labels(e, 'ISO-639-1').map((t) => t.toLowerCase())) ??
      setOf(Array.isArray(info.language_tags) ? info.language_tags : []),
    network: text(tags(e, 'n')[0]),
    isp: text(labels(e, 'host.isp')[0]),
    // host.as is "AS13335 Cloudflare, Inc." (the number is the fact); host.asn is the network's handle
    asn: text(labels(e, 'host.as')[0])?.match(/^as\d+/)?.[0] ?? text(labels(e, 'host.asn')[0]),
    ip: setOf(labels(e, 'dns.ipv4')),
    country: labels(e, 'countryCode')[0]?.toUpperCase() || undefined,
  }
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined)) as Partial<
    Record<FactKey, FactValue>
  >
}
