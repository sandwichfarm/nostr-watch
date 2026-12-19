import { isBlockedRelay, normalizeRelayUrl } from '../domain/relay-path.ts'

/** The URL codec is shared with the relay pages. Never send credentials, query strings or private hosts. */
export function probeTarget(value: unknown): string | null {
  const url = normalizeRelayUrl(value)
  if (!url?.startsWith('wss://') || isBlockedRelay(url)) return null
  try {
    const u = new URL(url)
    if (
      (!u.hostname.includes('.') && !u.hostname.startsWith('[')) ||
      /\.(onion|i2p|loki|fips|home|corp|alt)$/i.test(u.hostname) ||
      u.port === '0'
    )
      return null
    return normalizeRelayUrl(u.href)
  } catch {
    return null
  }
}

// A null fingerprint records a known missing document. Network hints have no observation yet.
export type Candidate = { url: string; fingerprint?: string | null }

/** Keep independent endpoints even if they announce the same relay information as their root. */
function independent(u: URL) {
  return (
    /^\/(inbox|outbox)$/.test(u.pathname) ||
    (u.hostname === 'lang.relays.land' && /^\/[a-z]{2}$/.test(u.pathname))
  )
}

/**
 * Relaymon's family rules, applied before opening sockets. Prefer shallow, short URLs, never
 * merge different ports, keep path-only deployments and distinct information documents. Collapse known missing
 * documents below an identified root or in a path-only family. Keep unobserved network hints.
 * Preserve discovery priority (the user's own relays come first) after choosing representatives.
 */
export function probeTargets(candidates: Iterable<Candidate>, blocked: ReadonlySet<string> = new Set()) {
  const found = new Map<string, Candidate>()
  for (const candidate of candidates) {
    const url = probeTarget(candidate.url)
    if (!url || blocked.has(url)) continue
    if (!found.has(url) || candidate.fingerprint !== undefined)
      found.set(url, { url, fingerprint: candidate.fingerprint })
  }
  const families = new Map<string, (Candidate & { parsed: URL })[]>()
  for (const candidate of found.values()) {
    const parsed = new URL(candidate.url)
    const family = families.get(parsed.origin) ?? []
    family.push({ ...candidate, parsed })
    families.set(parsed.origin, family)
  }
  for (const family of families.values()) {
    family.sort(
      (a, b) =>
        a.parsed.pathname.split('/').length - b.parsed.pathname.split('/').length ||
        a.url.length - b.url.length ||
        a.url.localeCompare(b.url),
    )
    const first = family[0]!
    const rootWithInfo = first.parsed.pathname === '/' && !!first.fingerprint
    const pathsWithoutInfo = first.parsed.pathname !== '/' && first.fingerprint === null
    const seen = new Set<string>()
    for (const { parsed, url, fingerprint } of family) {
      if (independent(parsed)) continue
      const path = parsed.pathname.toLowerCase()
      const mutated = /[a-f0-9]{64}|npub1[a-z0-9]{58}/.test(path) || path.includes(parsed.hostname)
      const missing = fingerprint === null && (rootWithInfo || (pathsWithoutInfo && url !== first.url))
      if (path !== '/' && (mutated || missing || (fingerprint && seen.has(fingerprint)))) {
        found.delete(url)
      } else if (fingerprint) seen.add(fingerprint)
    }
  }
  return [...found.keys()]
}

/** The relays of the chosen lists, each address as listed: nothing the visitor picked is merged away. */
export function listTargets(
  lists: ReadonlyMap<string, readonly string[]>,
  keys: Iterable<string>,
  blocked: ReadonlySet<string> = new Set(),
): Set<string> {
  const found = new Set<string>()
  for (const key of keys)
    for (const value of lists.get(key) ?? []) {
      const url = probeTarget(value)
      if (url && !blocked.has(url)) found.add(url)
    }
  return found
}
