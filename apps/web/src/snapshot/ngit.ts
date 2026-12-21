import { nip19, verifyEvent } from 'nostr-tools'
import type { RawEvent } from './schema.ts'

// Git repositories that live on nostr (NIP-34, ngit). A relay that reports a gitworkshop.dev page or a nostr://
// remote names a repository by its maintainer and identifier; its announcement (kind 30617) lists the https clone
// URLs (grasp servers and mirrors) and its state (kind 30618) the refs. scripts/software-git.ts clones from those.

export const NIP34 = { announcement: 30617, state: 30618 } as const
/** relays that carry NIP-34 events when an address names none */
export const NGIT_RELAYS = [
  'wss://relay.ngit.dev',
  'wss://gitnostr.com',
  'wss://nos.lol',
  'wss://relay.damus.io',
]

/** A NIP-34 repository: its maintainer (a pubkey, or a NIP-05 name to resolve), identifier and relay hints. */
export interface NgitAddress {
  pubkey: string | null
  nip05: string | null
  identifier: string
  relays: string[]
}

const HEX64 = /^[0-9a-f]{64}$/
const IDENT = /^[\w.~+-]{1,100}$/
const NIP05 = /^(?:[\w.+-]+@)?[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i
const HOST = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i

const decodeNpub = (s: string): string | null => {
  try {
    const d = nip19.decode(s)
    return d.type === 'npub' ? d.data : null
  } catch {
    return null
  }
}

const wss = (r: string) => (/^wss:\/\/[^\s/]+\/?$/i.test(r) ? r.replace(/\/$/, '') : null)

/**
 * The NIP-34 repository a software URL names, or null. Reads gitworkshop.dev pages (`/<npub|nip05>/<id>`,
 * `/<npub>/<relay host>/<id>`, `/<naddr>`) and nostr:// remotes (`nostr://<npub|nip05>[/<relay host>]/<id>`).
 */
export function ngitAddress(url: string | null | undefined): NgitAddress | null {
  if (!url) return null
  const s = url.trim()
  let parts: string[]
  if (/^nostr:\/\//i.test(s)) parts = s.slice(8).split('/').filter(Boolean)
  else {
    let u: URL
    try {
      u = new URL(s)
    } catch {
      return null
    }
    if (u.protocol !== 'https:' || u.hostname.toLowerCase() !== 'gitworkshop.dev') return null
    parts = u.pathname.split('/').filter(Boolean).map(decodeURIComponent)
  }
  if (parts.length === 1 && parts[0]!.startsWith('naddr1')) {
    try {
      const d = nip19.decode(parts[0]!)
      if (d.type !== 'naddr' || d.data.kind !== NIP34.announcement || !IDENT.test(d.data.identifier))
        return null
      return {
        pubkey: d.data.pubkey,
        nip05: null,
        identifier: d.data.identifier,
        relays: (d.data.relays ?? []).flatMap((r) => wss(r) ?? []),
      }
    } catch {
      return null
    }
  }
  if (parts.length < 2 || parts.length > 3) return null
  const [owner, ...rest] = parts as [string, ...string[]]
  const identifier = rest[rest.length - 1]!
  if (!IDENT.test(identifier)) return null
  const hint = rest.length === 2 && HOST.test(rest[0]!) ? [`wss://${rest[0]!.toLowerCase()}`] : []
  if (rest.length === 2 && !hint.length) return null
  const pubkey = owner.startsWith('npub1') ? decodeNpub(owner) : null
  if (pubkey) return { pubkey, nip05: null, identifier, relays: hint }
  if (NIP05.test(owner)) return { pubkey: null, nip05: owner.toLowerCase(), identifier, relays: hint }
  return null
}

/** What a repository's announcement and state say: https clone URLs, its web pages, and the relays to ask. */
export interface NgitRepo {
  clone: string[]
  web: string[]
  relays: string[]
  /** refs/tags/<name> → commit hash from the state event, when there is one */
  tags: Record<string, string>
  /** the default branch's head from the state event */
  head: string | null
}

// verify a fresh copy: nostr-tools caches a passed check on the event object, and a copy would carry it along
const verified = (e: RawEvent) =>
  verifyEvent({
    id: e.id,
    pubkey: e.pubkey,
    created_at: e.created_at,
    kind: e.kind,
    tags: e.tags,
    content: e.content,
    sig: e.sig,
  })

const tagValues = (e: RawEvent, name: string) =>
  e.tags.filter((t) => t[0] === name).flatMap((t) => t.slice(1))

/**
 * The newest valid announcement and state for the repository (signed by its maintainer, matching identifier),
 * read into clone URLs (https, deduplicated), web pages, relays and refs. Null without an announcement.
 */
export function readNgit(events: RawEvent[], pubkey: string, identifier: string): NgitRepo | null {
  const pick = (kind: number) =>
    events
      .filter(
        (e) =>
          e.kind === kind &&
          e.pubkey === pubkey &&
          e.tags.some((t) => t[0] === 'd' && t[1] === identifier) &&
          verified(e),
      )
      .sort((a, b) => b.created_at - a.created_at)[0]
  const ann = pick(NIP34.announcement)
  if (!ann) return null
  const https = (v: string) => /^https:\/\/[^\s"'<>]+$/i.test(v)
  const state = pick(NIP34.state)
  const tags: Record<string, string> = {}
  let head: string | null = null
  if (state) {
    const refs = new Map(
      state.tags.filter((t) => t[0]?.startsWith('refs/') && t[1]).map((t) => [t[0]!, t[1]!]),
    )
    // an annotated tag's peeled entry (refs/tags/v1^{}) names its commit, and wins over the tag object
    for (const [ref, sha] of refs) {
      if (!ref.startsWith('refs/tags/') || !/^[0-9a-f]{40}$/.test(sha)) continue
      const name = ref.slice(10).replace(/\^\{\}$/, '')
      if (ref.endsWith('^{}') || !(name in tags)) tags[name] = sha
    }
    const headRef = state.tags.find((t) => t[0] === 'HEAD')?.[1]?.replace(/^ref:\s*/, '')
    const h = headRef ? refs.get(headRef) : undefined
    head = h && /^[0-9a-f]{40}$/.test(h) ? h : null
  }
  return {
    clone: [...new Set(tagValues(ann, 'clone').filter(https))],
    web: [...new Set(tagValues(ann, 'web').filter(https))],
    relays: [...new Set(tagValues(ann, 'relays').flatMap((r) => wss(r) ?? []))],
    tags,
    head,
  }
}
