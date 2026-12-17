/**
 * Formatters for relay-provided values (parity item 7). They return plain text, never
 * HTML: the UI binds them as text nodes. Values that don't match their expected shape
 * are dropped rather than shown raw.
 */
export const NETWORK_SLUG_RE = /^[a-z0-9_-]+$/
export const IPV4_RE = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/
export const PUBKEY_HEX_RE = /^[0-9a-f]{64}$/

const CONTROL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g

/** Untrusted display text: strip control and bidi-override characters, trim, cap length. */
export function text(value: unknown, max = 200): string {
  if (typeof value !== 'string') return ''
  const clean = value.replace(CONTROL_RE, '').trim()
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean
}

export function networkSlug(value: unknown): string {
  return typeof value === 'string' && NETWORK_SLUG_RE.test(value) ? value : ''
}

export function ipv4(value: unknown): string {
  return typeof value === 'string' && IPV4_RE.test(value) ? value : ''
}

export function nips(value: unknown): number[] {
  if (!Array.isArray(value)) return []
  return [...new Set(value.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < 100000))].sort(
    (a, b) => a - b,
  )
}

export function pubkey(value: unknown): string {
  return typeof value === 'string' && PUBKEY_HEX_RE.test(value) ? value : ''
}

export function shortKey(hex: string): string {
  return PUBKEY_HEX_RE.test(hex) ? `${hex.slice(0, 8)}…${hex.slice(-4)}` : ''
}

export function ms(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? `${Math.round(value)} ms` : '—'
}

export function percent(value: unknown, digits = 1): string {
  return typeof value === 'number' && Number.isFinite(value) ? `${(value * 100).toFixed(digits)}%` : '—'
}

/** "just now", "5m ago", "3h ago", "2d ago" from a millisecond timestamp. */
export function ago(then: number | null | undefined, now: number): string {
  if (typeof then !== 'number' || !Number.isFinite(then)) return '—'
  const s = Math.max(0, Math.round((now - then) / 1000))
  if (s < 45) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)}m ago`
  if (s < 86400) return `${Math.round(s / 3600)}h ago`
  return `${Math.round(s / 86400)}d ago`
}
