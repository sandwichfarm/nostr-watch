import { isLocalNetworkUrl } from './network'
import { safeImageUrl } from './sanitize'

export { escapeHtml, publicImageUrl, safeHttpUrl, safeImageUrl } from './sanitize'

/**
 * Guard a same-site link built from data (parity item 9). Accepts only root-relative
 * paths: `/x`, never `//host` (protocol-relative) or `/\host` (browsers treat `\` as `/`).
 * Control characters and breakout characters are rejected. Returns '' on reject.
 */
export function safeInternalHref(input: unknown): string {
  if (typeof input !== 'string' || input.length === 0) return ''
  if (!/^\/(?![/\\])/.test(input)) return ''
  if (/[\u0000-\u001f\u007f"'<>\\`]/.test(input)) return ''
  return input
}

/**
 * Href for a link that may point on-site or off-site: internal paths pass through
 * safeInternalHref, anything else must be a public http(s) URL. Returns '' on reject.
 */
export function safeHref(input: unknown): string {
  if (typeof input !== 'string') return ''
  if (input.startsWith('/')) return safeInternalHref(input)
  if (!/^https?:\/\//i.test(input) || /[\u0000-\u001f\u007f"'<>\\`]/.test(input)) return ''
  if (isLocalNetworkUrl(input)) return ''
  return input
}

/**
 * CSS `url('…')` value for an untrusted image (parity item 10). The URL goes through
 * safeImageUrl, whose reject set includes `'`, so it can't break out of the quotes.
 */
export function cssImageUrl(input: unknown): string {
  const safe = safeImageUrl(input)
  return safe === '' ? '' : `url('${safe}')`
}
