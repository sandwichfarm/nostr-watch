/**
 * Pure models for the relay section islands: NIP-11 validation display,
 * geo coverage (empty-map rule, note #22) and the /relays/_/ fallback.
 * DOM-free and worker-free so they are unit-testable.
 */
import { isBlockedRelay, relayFromPath, relayPath } from '../../domain/relay-path'

/* ── NIP-11 validation ─────────────────────────────────────────── */

export interface AjvLikeError {
  instancePath?: string
  schemaPath?: string
  keyword?: string
  message?: string
  params?: Record<string, unknown>
}

export interface ValidationIssue {
  pointer: string
  message: string
  level: 'error' | 'warning'
}

export interface ValidationView {
  valid: boolean
  issues: ValidationIssue[]
}

const clip = (s: unknown, n: number): string => String(s ?? '').slice(0, n)

/** Map AJV-shaped errors/warnings into JSON-pointer-pinned issues, deduped and capped. */
export function toValidationView(
  result: { valid?: boolean; errors?: AjvLikeError[]; warnings?: AjvLikeError[] } | undefined,
  cap = 100,
): ValidationView {
  if (!result) return { valid: false, issues: [{ pointer: '', message: 'no result', level: 'error' }] }
  const seen = new Set<string>()
  const issues: ValidationIssue[] = []
  const push = (e: AjvLikeError, level: ValidationIssue['level']) => {
    const extra =
      e.keyword === 'additionalProperties' && e.params && 'additionalProperty' in e.params
        ? `/${clip(e.params.additionalProperty, 120)}`
        : ''
    const pointer = clip(e.instancePath ?? '', 300) + extra
    const message = clip(e.message ?? e.keyword ?? 'invalid', 300)
    const id = `${level}|${pointer}|${message}`
    if (seen.has(id) || issues.length >= cap) return
    seen.add(id)
    issues.push({ pointer, message, level })
  }
  for (const e of result.errors ?? []) push(e, 'error')
  for (const w of result.warnings ?? []) push(w, 'warning')
  return { valid: result.valid === true && !issues.some((i) => i.level === 'error'), issues }
}

/* ── Geo coverage (note #22) ───────────────────────────────────── */

export interface GeoPoint {
  lat: number
  lon: number
}

export type GeoCoverage =
  | { kind: 'none'; total: number }
  | { kind: 'some'; located: number; total: number }
  | { kind: 'all'; located: number; total: number }

export const isValidGeo = (p: Partial<GeoPoint> | null | undefined): p is GeoPoint =>
  !!p &&
  typeof p.lat === 'number' &&
  typeof p.lon === 'number' &&
  Number.isFinite(p.lat) &&
  Number.isFinite(p.lon) &&
  Math.abs(p.lat) <= 90 &&
  Math.abs(p.lon) <= 180

export function geoCoverage(points: Array<Partial<GeoPoint> | null | undefined>): GeoCoverage {
  const total = points.length
  const located = points.filter(isValidGeo).length
  if (located === 0) return { kind: 'none', total }
  return located === total ? { kind: 'all', located, total } : { kind: 'some', located, total }
}

/** Neutral copy for the collapsible row; never an error tone. */
export function geoSummary(c: GeoCoverage, noun = 'relays'): string {
  if (c.kind === 'none') {
    return c.total === 1
      ? 'location · this relay could not be geolocated'
      : `location · none of these ${c.total} ${noun} could be geolocated`
  }
  if (c.kind === 'some')
    return `${c.located} of ${c.total} ${noun} located · ${c.total - c.located} without location`
  return `${c.located} of ${c.total} ${noun} located`
}

export const GEO_WHY = [
  'Monitors only publish a location when they can resolve one for the relay.',
  'Tor, I2P and other overlay addresses have no public location.',
  'CDN and anycast IPs map to many places, so monitors may skip them.',
] as const

export const GEO_HOW = [
  'Publish NIP-66 reports with a geohash for your relay.',
  'Set a country in your NIP-11 document (relay_countries).',
] as const

/** Bounds with padding for fitting a map to the located points. */
export function fitBounds(points: GeoPoint[], pad = 5): [[number, number], [number, number]] | null {
  if (!points.length) return null
  let s = 90,
    w = 180,
    n = -90,
    e = -180
  for (const p of points) {
    s = Math.min(s, p.lat)
    n = Math.max(n, p.lat)
    w = Math.min(w, p.lon)
    e = Math.max(e, p.lon)
  }
  return [
    [Math.max(-90, s - pad), Math.max(-180, w - pad)],
    [Math.min(90, n + pad), Math.min(180, e + pad)],
  ]
}

/* ── /relays/_/ fallback ───────────────────────────────────────── */

export type FallbackTarget =
  | { ok: true; url: string; canonicalPath: string }
  | { ok: false; reason: 'missing' | 'invalid' | 'blocked' }

/**
 * Resolve the relay a visitor asked for on the 404/fallback page from the
 * current location. Only same-origin /relays/<proto>/<host>/ paths are
 * accepted; anything else is "invalid". The result is canonicalised through
 * the shared relay-path codec, never echoed raw.
 */
export function resolveFallback(pathname: string): FallbackTarget {
  if (typeof pathname !== 'string' || !pathname.startsWith('/relays/'))
    return { ok: false, reason: 'missing' }
  const rest = pathname.replace(/^\/relays\/(?:_\/)?/, '/relays/')
  if (rest === '/relays/' || rest === '/relays') return { ok: false, reason: 'missing' }
  const url = relayFromPath(rest)
  if (!url) return { ok: false, reason: 'invalid' }
  if (isBlockedRelay(url)) return { ok: false, reason: 'blocked' }
  const canonicalPath = relayPath(url)
  if (!canonicalPath) return { ok: false, reason: 'invalid' }
  return { ok: true, url, canonicalPath }
}
