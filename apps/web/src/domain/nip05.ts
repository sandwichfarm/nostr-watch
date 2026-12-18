// NIP-05 identifiers as people read them. Display only: the verifier and data attributes keep the raw claim.

/**
 * The base identifier `_@example.com` is the domain's own key (NIP-05 says clients may show it as just the
 * domain), so it reads `example.com`. Every other identifier is shown as claimed.
 */
export function nip05Display(id: string): string {
  const at = id.indexOf('@')
  return at === 1 && id[0] === '_' ? id.slice(2) : id
}

/**
 * How long check number `attempt` (0 = the automatic one on page load, then one per recheck click) waits for
 * the domain. Each recheck waits longer, up to 30 s: the remote-fetch service worker gives up on any request
 * after 30 s, so a longer wait would not be one.
 */
export const NIP05_TIMEOUTS_MS = [8_000, 15_000, 22_000, 30_000] as const

export function nip05Timeout(attempt: number): number {
  const i = Math.min(Math.max(0, Math.floor(attempt) || 0), NIP05_TIMEOUTS_MS.length - 1)
  return NIP05_TIMEOUTS_MS[i]!
}
