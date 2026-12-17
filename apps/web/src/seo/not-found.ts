import { njumpTarget } from './redirects.ts'
import { relayFromPath } from '../domain/relay-path.ts'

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
