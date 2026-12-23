import { verifyEvent, type NostrEvent } from 'applesauce-core/helpers'
import { lightningAddress } from '../domain/lightning-address.ts'
import { pubkey } from '../domain/format.ts'
import { prefs } from '../prefs/index.ts'
import { createProfileLookup, profileRelays } from '../napplets/common.ts'
import { requestOnce } from '../napplets/relay-req.ts'
import { TEST_OVERRIDES, testRelayOverride } from '../islands/relay/test-overrides.ts'
import { selectedAuthors } from './live.ts'
import type { WatchSeed } from './model.ts'

const CACHE_MS = 5 * 60_000
const RETRY_MS = 30_000
const CACHE_MAX = 128
const RELAYS_MAX = 8

type Entry = {
  expires: number
  value: string | null
  promise: Promise<string | null>
}

function verified(e: NostrEvent): boolean {
  try {
    return verifyEvent(e)
  } catch {
    return false
  }
}

/** Read only the active heading's profile, with a bounded lifetime cache. A signed profile that removes its
 * address supersedes the older snapshot claim. With no usable answer the last known claim is still available. */
export function watchProfiles(
  host: HTMLElement,
  seed: WatchSeed,
): (pubkey: string) => Promise<string | null> {
  const relays = (
    (TEST_OVERRIDES && testRelayOverride(globalThis.location?.search ?? '')) ||
    profileRelays(host.dataset.profileRelays)
  ).slice(0, RELAYS_MAX)
  const monitors = new Set(seed.monitors.map((m) => m.key))
  const cache = new Map<string, Entry>()
  const p = prefs()
  const enabled = (key: string) => {
    const authors = selectedAuthors(host)
    return (
      relays.length &&
      p.get('table.live') !== false &&
      (p.get('sources.enabled') as string[]).includes('nip66') &&
      (!monitors.has(key) || !authors.length || authors.includes(key))
    )
  }
  return async (key) => {
    if (!pubkey(key)) return null
    const cached = cache.get(key)
    const fallback = cached ? cached.value : lightningAddress(seed.lud16?.[key])
    if (!enabled(key)) return fallback
    if (cached && Date.now() < cached.expires) return cached.promise

    // Reuse the signed kind-0 lookup with no alongside batch; only this pubkey is requested.
    const lookup = createProfileLookup({ relays, req: requestOnce, verify: verified })
    const entry: Entry = { expires: Infinity, value: fallback, promise: Promise.resolve(fallback) }
    entry.promise = lookup(key)
      .then((result) => {
        entry.expires = Date.now() + (result.result ? CACHE_MS : RETRY_MS)
        entry.value = result.result ? lightningAddress(result.profile?.lud16) : fallback
        return entry.value
      })
      .catch(() => {
        entry.expires = Date.now() + RETRY_MS
        return fallback
      })
    cache.delete(key)
    cache.set(key, entry)
    if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!)
    return entry.promise
  }
}
