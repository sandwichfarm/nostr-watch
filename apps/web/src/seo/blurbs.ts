// Generated meta descriptions for relays without their own (scripts/relay-blurbs.ts): the facts a model may use, the
// checks its sentence must pass, and the stored document. Pure, so the guard rails are unit-tested.
import { metaText } from './meta.ts'
import type { SnapshotRelay } from '../snapshot/schema.ts'

export const BLURB_REFRESH_S = 30 * 86400
export type BlurbDoc = { v: 1; blurbs: Record<string, { at: number; text: string }> }

const NOTABLE: Record<number, string> = {
  17: 'private direct messages (NIP-17)',
  29: 'relay-based groups (NIP-29)',
  42: 'client authentication (NIP-42)',
  45: 'event counts (NIP-45)',
  50: 'search (NIP-50)',
  59: 'gift-wrapped events (NIP-59)',
  70: 'protected events (NIP-70)',
  77: 'negentropy sync (NIP-77)',
  86: 'a management API (NIP-86)',
}
const regions = new Intl.DisplayNames('en', { type: 'region', fallback: 'none' })

/** The facts a summary may draw on: structured and slow-changing. Never the operator's own name or description. */
export function blurbFacts(r: SnapshotRelay): string {
  const lines = [
    `host: ${r.proto === 'ws' ? 'ws://' : ''}${r.host}`,
    `network: ${r.network}`,
    r.software.family && `software: ${metaText(r.software.family, 40)}`,
    r.cc && `country: ${(/^[a-z]{2}$/i.test(r.cc) && regions.of(r.cc.toUpperCase())) || r.cc}`,
    `access: ${r.requirements.payment ? 'paid' : r.requirements.auth ? 'requires authentication' : 'open'}${r.requirements.pow ? ', proof of work required' : ''}${r.requirements.writes ? ', restricted writes' : ''}`,
    `supported NIPs: ${r.nips.length}`,
    ...r.nips.flatMap((n) => (NOTABLE[n] ? [`supports ${NOTABLE[n]}`] : [])),
    r.info?.limits?.content != null && `max content length: ${r.info.limits.content}`,
    r.info?.retention && 'publishes a retention policy',
  ]
  return lines.filter(Boolean).join('\n')
}

/** A model's sentence, accepted only if it is one plain sentence of meta length that names the host. */
export function cleanBlurb(text: string, host: string): string | null {
  const s = metaText(text, 400)
  if (s.length < 60 || s.length > 160) return null
  if (!s.toLowerCase().includes(host.toLowerCase())) return null
  if (/https?:\/\/|<|>|["“”]/.test(s)) return null
  return s
}

export function readBlurbs(raw: unknown): BlurbDoc {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const src =
    o.v === 1 && o.blurbs && typeof o.blurbs === 'object' ? (o.blurbs as Record<string, unknown>) : {}
  const blurbs: BlurbDoc['blurbs'] = {}
  for (const [url, v] of Object.entries(src)) {
    const e = v as { at?: unknown; text?: unknown }
    if (typeof e?.at === 'number' && typeof e.text === 'string' && e.text.length <= 160)
      blurbs[url] = { at: e.at, text: e.text }
  }
  return { v: 1, blurbs }
}
