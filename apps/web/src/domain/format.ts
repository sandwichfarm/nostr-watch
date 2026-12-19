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

// ---- display modes (preferences › numbers and time) ------------------------------------------------------
// The head script and prefs/apply.ts put them on <html data-numbers / data-time>; prefs/modes.ts reads them for
// the islands, live layers and the idle display pass (prefs/display.ts). Here they are plain parameters; the
// defaults are what the build writes into the static HTML.
export type NumMode = 'en' | 'space' | 'dot'
export type TimeMode = 'relative' | 'absolute' | 'utc'
/** the group separator per mode (space is a narrow no-break space, as fr-FR, so a number never wraps) */
export const GROUP_SEP: Record<NumMode, string> = { en: ',', space: '\u202f', dot: '.' }

/** A whole number with digit grouping in the visitor's style (mockups core.js › fmtN): 1,234 · 1 234 · 1.234. */
export function num(n: number, mode: NumMode = 'en'): string {
  const r = Math.round(n)
  const digits = String(Math.abs(r)).replace(/\B(?=(\d{3})+(?!\d))/g, GROUP_SEP[mode])
  return r < 0 ? `-${digits}` : digits
}

const p2 = (n: number) => String(n).padStart(2, '0')
/**
 * A timestamp (ms) as a date and time: local for `absolute`, utc (suffixed) for `utc`. The same day as `now`
 * shows the time only; `short` keeps table cells narrow (hh:mm, or mm-dd on an earlier day).
 */
export function stamp(at: number, now: number, mode: TimeMode, short = false): string {
  const d = new Date(at)
  const n = new Date(now)
  const utc = mode === 'utc'
  const [Y, M, D, h, m, s] = utc
    ? [
        d.getUTCFullYear(),
        d.getUTCMonth() + 1,
        d.getUTCDate(),
        d.getUTCHours(),
        d.getUTCMinutes(),
        d.getUTCSeconds(),
      ]
    : [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()]
  const sameDay = utc
    ? d.toISOString().slice(0, 10) === n.toISOString().slice(0, 10)
    : d.toDateString() === n.toDateString()
  const sfx = utc ? ' utc' : ''
  if (short) return (sameDay ? `${p2(h)}:${p2(m)}` : `${p2(M)}-${p2(D)}`) + sfx
  return (sameDay ? `${p2(h)}:${p2(m)}:${p2(s)}` : `${Y}-${p2(M)}-${p2(D)} ${p2(h)}:${p2(m)}`) + sfx
}

/** A clock time (unix seconds) in the visitor's time style: utc by default and for `utc`, local for `absolute`. */
export function clockOf(sec: number, mode: TimeMode = 'relative'): string {
  const d = new Date(sec * 1000)
  return mode === 'absolute'
    ? `${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`
    : d.toISOString().slice(11, 19)
}

/**
 * "just now", "5m ago", "3h ago", "2d ago" from a millisecond timestamp; in the absolute and utc time styles,
 * the timestamp itself (`stamp`).
 */
export function ago(then: number | null | undefined, now: number, mode: TimeMode = 'relative'): string {
  if (typeof then !== 'number' || !Number.isFinite(then)) return '—'
  if (mode !== 'relative') return stamp(then, now, mode)
  const s = Math.max(0, Math.round((now - then) / 1000))
  if (s < 45) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)}m ago`
  if (s < 86400) return `${Math.round(s / 3600)}h ago`
  return `${Math.round(s / 86400)}d ago`
}
