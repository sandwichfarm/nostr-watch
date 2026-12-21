import { isLocalNetworkUrl } from '@nostrwatch/utils'

/**
 * Relay URL ⇄ site path codec. Path shape matches the old site, so existing links keep
 * working: `wss://relay.damus.io` ⇄ `/relays/wss/relay.damus.io/`, and a relay path
 * segment is kept: `wss://host/inbox` ⇄ `/relays/wss/host/inbox/`.
 */
export interface ParsedRelay {
  proto: 'ws' | 'wss'
  host: string
  path: string
}

const HOST_RE =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?::\d{1,5})?$|^\[[0-9a-f:.]+\](?::\d{1,5})?$|^\d{1,3}(?:\.\d{1,3}){3}(?::\d{1,5})?$/
const PATH_SEG_RE = /^[A-Za-z0-9._~-]+$/

/** Normalise a relay URL: lower-case scheme and host, no trailing slash, no default port. Null if invalid. */
export function normalizeRelayUrl(input: unknown): string | null {
  const parsed = parseRelayUrl(input)
  if (!parsed) return null
  return `${parsed.proto}://${parsed.host}${parsed.path ? `/${parsed.path}` : ''}`
}

export function parseRelayUrl(input: unknown): ParsedRelay | null {
  if (typeof input !== 'string' || input.length > 512) return null
  const m = /^(wss?):\/\/([^/?#]+)((?:\/[^?#]*)?)$/i.exec(input.trim())
  if (!m) return null
  const proto = m[1]!.toLowerCase() as 'ws' | 'wss'
  let host = m[2]!.toLowerCase()
  if (host.includes('@')) return null
  if ((proto === 'wss' && host.endsWith(':443')) || (proto === 'ws' && host.endsWith(':80')))
    host = host.replace(/:\d+$/, '')
  if (!HOST_RE.test(host)) return null
  const segs = m[3]!.split('/').filter(Boolean)
  if (m[3]!.includes('//') || !segs.every((s) => PATH_SEG_RE.test(s) && s !== '.' && s !== '..')) return null
  return { proto, host, path: segs.join('/') }
}

/** Site path for a relay URL, or null if the URL is not a valid relay URL. */
export function relayPath(url: unknown, sub = ''): string | null {
  const p = parseRelayUrl(url)
  if (!p) return null
  if (sub && !/^(checks|info|audit|geo|updates)$/.test(sub)) return null
  return `/relays/${p.proto}/${p.host}/${p.path ? `${p.path}/` : ''}${sub ? `${sub}/` : ''}`
}

/** Relay URL from a site path (inverse of relayPath, ignoring a sub-page suffix). */
export function relayFromPath(path: unknown): string | null {
  if (typeof path !== 'string') return null
  const m = /^\/relays\/(wss?)\/(.+?)\/?$/.exec(path)
  if (!m) return null
  const parts = m[2]!.split('/')
  if (parts.length > 1 && /^(checks|info|audit|geo|updates)$/.test(parts[parts.length - 1]!)) parts.pop()
  return normalizeRelayUrl(`${m[1]}://${parts.join('/')}`)
}

/** True when a user-entered relay must not be connected to (local or private network). */
export function isBlockedRelay(url: unknown): boolean {
  const n = normalizeRelayUrl(url)
  if (!n) return true
  return isLocalNetworkUrl(n.replace(/^ws/, 'http'))
}
