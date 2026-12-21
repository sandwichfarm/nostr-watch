import { npubEncode } from 'applesauce-core/helpers/pointers'
import { njumpTarget } from './redirects.ts'
import { isBlockedRelay, normalizeRelayUrl, relayFromPath, relayPath } from '../domain/relay-path.ts'

/** Relay tabs of the old site whose name changed. Its `operator` and `feed` tabs are left out: relays use those paths. */
const OLD_TABS: Record<string, string> = { audits: 'audit', 'nip-11': 'info', insights: '' }

/** The page that replaced an address of the old site, or null. Only ever an on-site path built from validated parts. */
function movedTo(pathname: string): string | null {
  const person = /^\/(monitors|operators)\/([0-9a-f]{64})\/?$/.exec(pathname)
  if (person) return `/${person[1]}/${npubEncode(person[2]!)}/`
  const tab = /^(\/relays\/wss?\/.+)\/(audits|nip-11|insights)\/?$/.exec(pathname)
  if (tab) {
    const url = relayFromPath(`${tab[1]}/`)
    return url && relayPath(url, OLD_TABS[tab[2]!])
  }
  if (/^\/relays\/software\/./.test(pathname)) return '/software/'
  if (/^\/relays\/isps\/./.test(pathname)) return '/relays/?group=isp'
  if (/^\/relays\/(?:geography\/.|find\/.|map\/?$)/.test(pathname)) return '/relays/'
  return null
}

/** Where the static 404 page sends a visitor, or null to stay: an old `/note/<id>` (validated, to njump) or a moved page. */
export function notFoundTarget(pathname: string): string | null {
  const note = /^\/note\/([^/]+)\/?$/.exec(pathname)
  if (!note) return movedTo(pathname)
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
