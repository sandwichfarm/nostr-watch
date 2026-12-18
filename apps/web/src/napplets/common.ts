// NAP-COMMON profile lookup for the slot shell (draft, napplet/naps PR #67 @ 8cd0eae; `RelayEventResult` is
// NAP-RELAY's, PR #2 @ 9f30b35). `common.getProfile` reads the latest kind 0 from this site's own profile relays.
// This shell has no signed-in user, so every other operation keeps its signed-out answer (host.ts).
// No DOM, no sockets and no Kehto here: the relay request and the signature check are passed in.
import { decodePointer } from 'applesauce-core/helpers/pointers'
import type { NostrEvent } from 'applesauce-core/helpers/event'

const HEX64 = /^[0-9a-f]{64}$/
/** NIP-19 strings longer than this are refused (NAP-COMMON › decodeNip19). */
const NIP19_MAX = 5000
/** Authors in one request: the pubkey asked for, plus the other monitors the napplet is about to ask for. */
const BATCH_MAX = 250

export interface ProfileResult {
  ok: boolean
  pubkey: string
  profile?: Record<string, unknown> | null
  result?: { event: NostrEvent; sidecar?: { relayHints: string[] } }
  error?: string
}

export interface ProfileLookupOptions {
  /** the relays to read kind 0 from; an `nprofile`'s own relays are never contacted (a napplet could pick them) */
  relays: readonly string[]
  /** one request to one relay: its stored events, and whether it answered */
  req(
    relay: string,
    filter: { kinds: number[]; authors: string[] },
    timeoutMs: number,
  ): Promise<{ events: NostrEvent[]; eose: boolean }>
  verify(event: NostrEvent): boolean
  /** kind 0 events the shell already holds */
  known?(pubkey: string): NostrEvent | undefined
  /** pubkeys worth asking for in the same request (the monitors the napplet shows) */
  alongside?(): Iterable<string>
  /** the whole lookup; monitor-globe gives up on an answer after 6 s */
  timeoutMs?: number
  /** once a profile is found, how long a slower relay may still bring a newer one */
  graceMs?: number
}

/** A `CommonProfileTarget` (hex pubkey, npub or nprofile) as a hex pubkey, else null. */
export function profileTarget(target: unknown): string | null {
  if (typeof target !== 'string' || target.length > NIP19_MAX) return null
  if (HEX64.test(target)) return target
  if (!/^(npub|nprofile)1/i.test(target)) return null
  try {
    const d = decodePointer(target)
    const hex = d.type === 'npub' ? d.data : d.type === 'nprofile' ? d.data.pubkey : ''
    return HEX64.test(hex) ? hex : null
  } catch {
    return null
  }
}

const TEXT_FIELDS = ['name', 'displayName', 'about', 'picture', 'banner', 'nip05', 'lud16', 'website']

/** Kind 0 content as `CommonProfileData`: `display_name` becomes `displayName`, and the named fields are text or absent. */
export function profileData(content: string): Record<string, unknown> | null {
  let raw: unknown
  try {
    raw = JSON.parse(content)
  } catch {
    return null
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const { display_name: displayName, ...data } = raw as Record<string, unknown>
  if (typeof displayName === 'string' && displayName) data.displayName = displayName
  for (const k of TEXT_FIELDS) if (k in data && typeof data[k] !== 'string') delete data[k]
  return data
}

/**
 * `common.getProfile`: asks every relay at once and answers with the newest event that checks out. Lookups share
 * requests and answers; a lookup that no relay answered is forgotten, so the next one tries again.
 */
export function createProfileLookup(o: ProfileLookupOptions): (target: unknown) => Promise<ProfileResult> {
  const timeoutMs = o.timeoutMs ?? 4500
  const graceMs = o.graceMs ?? 600
  /**
   * kind 0 events by pubkey, not checked yet. A check blocks the page's main thread for milliseconds, and one request
   * brings every monitor's profile, so only what is asked for is checked (`newest`).
   */
  const found = new Map<string, { event: NostrEvent; same: string; relays: Set<string>; valid?: boolean }[]>()
  /** per pubkey: resolves to whether any relay answered */
  const lookups = new Map<string, Promise<boolean>>()
  const take = (event: NostrEvent, relay: string | null) => {
    const { id, sig, created_at, tags, content } = event
    // the whole event, not its id: an unchecked copy with one field changed must not swallow the real one
    const same = JSON.stringify([id, sig, created_at, tags, content])
    const held = found.get(event.pubkey) ?? []
    found.set(event.pubkey, held)
    const copy = held.find((c) => c.same === same)
    if (!copy) held.push({ event, same, relays: new Set(relay ? [relay] : []) })
    else if (relay) copy.relays.add(relay)
  }

  /** The newest event of a pubkey with a good signature; NIP-01 breaks a tie with the lower id. */
  const newest = (pubkey: string) =>
    [...(found.get(pubkey) ?? [])]
      .sort((a, b) => b.event.created_at - a.event.created_at || (a.event.id < b.event.id ? -1 : 1))
      .find((c) => (c.valid ??= o.verify(c.event)))

  function ask(pubkey: string): void {
    const authors = [pubkey]
    for (const p of o.alongside?.() ?? []) {
      if (authors.length >= BATCH_MAX) break
      if (HEX64.test(p) && !lookups.has(p) && !authors.includes(p)) authors.push(p)
    }
    const wanted = new Set(authors)
    const open = new Map<string, (answered: boolean) => void>()
    for (const p of authors) lookups.set(p, new Promise((resolve) => open.set(p, resolve)))
    const settle = (p: string, answered: boolean) => {
      const resolve = open.get(p)
      if (!resolve) return
      open.delete(p)
      if (!answered) lookups.delete(p)
      resolve(answered)
    }
    let answered = false
    const finish = () => {
      clearTimeout(deadline)
      for (const p of [...open.keys()]) settle(p, answered)
    }
    const deadline = setTimeout(finish, timeoutMs)
    const one = async (relay: string) => {
      const r = await o.req(relay, { kinds: [0], authors }, timeoutMs).catch(() => null)
      if (!r) return
      if (r.eose) answered = true
      const got = new Set<string>()
      for (const e of r.events) {
        // a relay can send anything: only a kind 0 of someone we asked for counts, once its signature is checked
        if (e.kind !== 0 || !wanted.has(e.pubkey)) continue
        take(e, relay)
        got.add(e.pubkey)
      }
      if (got.size) setTimeout(() => got.forEach((p) => settle(p, true)), graceMs)
    }
    void Promise.all(o.relays.map(one)).then(finish)
  }

  return async (target) => {
    const pubkey = profileTarget(target)
    if (!pubkey) return { ok: false, pubkey: '', error: 'invalid-profile-target' }
    const held = o.known?.(pubkey)
    if (held) take(held, null)
    let answered = true
    if (o.relays.length) {
      if (!lookups.has(pubkey)) ask(pubkey)
      answered = await lookups.get(pubkey)!
    }
    const hit = newest(pubkey)
    if (!hit)
      return answered
        ? { ok: true, pubkey, profile: null }
        : { ok: false, pubkey, profile: null, error: 'relay-timeout' }
    return {
      ok: true,
      pubkey,
      profile: profileData(hit.event.content),
      result: {
        event: hit.event,
        ...(hit.relays.size ? { sidecar: { relayHints: [...hit.relays] } } : {}),
      },
    }
  }
}

/** The relays profiles are read from, as rendered into the shell document: ws(s) URLs, each once. */
export function profileRelays(list: unknown): string[] {
  if (typeof list !== 'string') return []
  return [...new Set(list.split(',').map((u) => u.trim()))].filter(
    (u) => URL.canParse(u) && /^wss?:\/\//i.test(u),
  )
}

/**
 * The shell document's `connect-src`: itself and exactly the profile relays. The napplet's own document never gets
 * these: Kehto gives it a stricter policy of its own (`connect-src 'none'`).
 */
export const shellConnectSrc = (relays: readonly string[], extra: readonly string[] = []): string =>
  ['connect-src', "'self'", ...new Set(relays.map((u) => new URL(u).origin)), ...extra].join(' ')
