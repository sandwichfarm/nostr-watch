import { njumpTarget } from './redirects.ts'
import { isBlockedRelay, normalizeRelayUrl, relayFromPath } from '../domain/relay-path.ts'

/**
 * Where the static 404 page sends a visitor, or null to stay. Two cases only:
 * an old `/note/<id>` (validated, to njump) and a relay path not in the snapshot (to `/relays/_/`).
 * Nothing else is redirected, and never off-site except a validated njump id.
 */
export function notFoundTarget(pathname: string): string | null {
  const note = /^\/note\/([^/]+)\/?$/.exec(pathname)
  if (note) return njumpTarget(decodeURIComponent(note[1]!)) ?? '/'
  const relay = relayFromPath(pathname)
  if (relay) return `/relays/_/?url=${encodeURIComponent(relay)}`
  return null
}

/**
 * The 404 page's "try it as a relay": the path's first segment read as a relay host (`/nos.lol/` → `wss://nos.lol/`),
 * for the live fallback page. Null when it can't be a relay host (then the button opens the fallback page as is).
 */
export function relayGuess(pathname: string): string | null {
  let seg: string
  try {
    seg = decodeURIComponent(pathname.split('/').filter(Boolean)[0] ?? '')
  } catch {
    return null
  }
  if (!seg.includes('.')) return null
  const url = normalizeRelayUrl(`wss://${seg}`)
  return url && !isBlockedRelay(url) ? `${url}/` : null
}
