import { njumpTarget } from './redirects.ts'
import { isBlockedRelay, normalizeRelayUrl, relayFromPath } from '../domain/relay-path.ts'

/** Where the static 404 page sends a visitor, or null to stay: only an old `/note/<id>` (validated, to njump). */
export function notFoundTarget(pathname: string): string | null {
  const note = /^\/note\/([^/]+)\/?$/.exec(pathname)
  if (!note) return null
  let id: string
  try {
    id = decodeURIComponent(note[1]!)
  } catch {
    return '/'
  }
  return njumpTarget(id) ?? '/'
}

/** Is this the address of a relay (which the 404 page looks up live before it says anything)? */
export const isRelayAddress = (pathname: string): boolean => relayFromPath(pathname) !== null

/**
 * The 404 page's "try it as a relay": the path's first segment read as a relay host (`/nos.lol/` → `wss://nos.lol/`),
 * for the live lookup. Null when it can't be a relay host (then the button opens the lookup page as is).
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
