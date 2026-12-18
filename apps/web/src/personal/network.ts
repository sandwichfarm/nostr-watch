import { validateEvent, verifyEvent, type Event } from 'nostr-tools/pure'
import { publicImageUrl } from '../security/sanitize.ts'
import {
  BLOCKED,
  RELAYS,
  SET,
  STANDARD,
  listAddress,
  listKey,
  listsFrom,
  relayEntries,
  tag,
  type List,
} from './lists.ts'

export const OWNER_KINDS = [0, 3, ...STANDARD.map((l) => l.kind)]
export const FOLLOW_KINDS = [0, RELAYS, 10050, 10007, 10012, SET]
export type Person = { pubkey: string; name: string; picture?: string }
export type NetworkRelay = {
  url: string
  mine: string[]
  users: Person[]
  readers: number
  writers: number
  /** People reached by publishing to this relay, beyond the owner's existing write relays. */
  additional: number
}
export type Network = {
  profile: Person
  follows: string[]
  resolved: number
  covered: number
  relays: NetworkRelay[]
  blocked: Set<string>
  lists: List[]
}

const KEY = /^[0-9a-f]{64}$/
const short = (pk: string) => `${pk.slice(0, 8)}…${pk.slice(-4)}`

export function person(pubkey: string, event?: Event): Person {
  try {
    const meta = JSON.parse(event?.content ?? '{}')
    const name = [meta.display_name, meta.name].find((s) => typeof s === 'string' && s.trim())
    const picture = publicImageUrl(meta.picture)
    return {
      pubkey,
      name: name?.trim().slice(0, 80) || short(pubkey),
      picture: picture?.startsWith('https://') && picture.length < 2048 ? picture : undefined,
    }
  } catch {
    return { pubkey, name: short(pubkey) }
  }
}

export function followsOf(event?: Event): string[] {
  return [
    ...new Set(
      event?.tags.flatMap(([t, pk]) => (t === 'p' && KEY.test(pk) && pk !== event.pubkey ? [pk] : [])),
    ),
  ]
}

/** NIP-01's tie breaker for replaceable events is the lexicographically lowest event id. */
export function newer(event: Event, old?: Event) {
  return (
    !old || event.created_at > old.created_at || (event.created_at === old.created_at && event.id < old.id)
  )
}

/** Validate again at the account boundary. No returned author, kind, or claimed signature is trusted. */
export function verified(event: Event, authors: ReadonlySet<string>, kinds: readonly number[]) {
  try {
    // Do not inherit another consumer's cached verification symbol on a copied event.
    const { id, sig, pubkey, kind, created_at, content, tags } = event
    const candidate = { id, sig, pubkey, kind, created_at, content, tags }
    return (
      authors.has(pubkey) &&
      kinds.includes(kind) &&
      created_at <= Date.now() / 1000 + 300 &&
      Number.isSafeInteger(created_at) &&
      created_at > 0 &&
      tags.length <= 50000 &&
      content.length <= 512 * 1024 &&
      validateEvent(candidate) &&
      verifyEvent(candidate)
    )
  } catch {
    return false
  }
}

/** This account's signed events live only in memory. Keep one version per replaceable coordinate. */
export class NetworkIndex {
  private cached?: Network
  private records = new Map<string, Map<string, Event>>()
  private removed = new Map<string, number>()
  constructor(readonly owner: string) {}

  ingest(event: Event) {
    if (event.kind === 5) {
      if (event.pubkey !== this.owner) return
      this.cached = undefined
      for (const [t, value] of event.tags) {
        if (!value || (t !== 'e' && !(t === 'a' && value.startsWith(`${SET}:${this.owner}:`)))) continue
        this.removed.set(value, Math.max(event.created_at, this.removed.get(value) ?? 0))
      }
      return
    }
    const records = this.records.get(event.pubkey) ?? new Map<string, Event>()
    const key = listKey(event.kind, tag(event, 'd'))
    if (!newer(event, records.get(key))) return
    this.cached = undefined
    records.set(key, event)
    this.records.set(event.pubkey, records)
  }

  events(pk = this.owner): Event[] {
    const events = [...(this.records.get(pk)?.values() ?? [])]
    if (pk !== this.owner) return events
    return events.filter(
      (e) =>
        e.kind !== SET ||
        (e.created_at > this.deletedAt(tag(e, 'd')) && e.created_at > (this.removed.get(e.id) ?? 0)),
    )
  }

  keepFollows(follows: string[]) {
    const keep = new Set([this.owner, ...follows])
    for (const pk of this.records.keys()) if (!keep.has(pk)) this.records.delete(pk)
  }

  deletedAt(identifier: string) {
    return this.removed.get(`${SET}:${this.owner}:${identifier}`) ?? 0
  }

  view(): Network {
    if (this.cached) return this.cached
    const mine = this.events()
    const lists = listsFrom(mine)
    const blocked = new Set(lists.find((l) => l.kind === BLOCKED)!.entries.map((e) => e.url))
    const contacts = mine.find((e) => e.kind === 3)
    const follows = followsOf(contacts)
    const hints = new Map(contacts?.tags.filter((t) => t[0] === 'p' && t[2]).map((t) => [t[1], t[2]]))
    const byUrl = new Map<string, NetworkRelay>()
    const relay = (url: string) => {
      if (blocked.has(url)) return
      if (!byUrl.has(url)) byUrl.set(url, { url, mine: [], users: [], readers: 0, writers: 0, additional: 0 })
      return byUrl.get(url)!
    }
    const publish = new Set<string>()
    for (const list of lists) {
      for (const { url, access } of list.entries) {
        relay(url)?.mine.push(list.name)
        if (list.kind === RELAYS && access !== 'read' && !blocked.has(url)) publish.add(url)
      }
    }
    if (!mine.some((e) => e.kind === RELAYS) && contacts?.content) {
      try {
        const legacy = JSON.parse(contacts.content)
        for (const key of Object.keys(legacy)) {
          const url = listAddress(key)
          if (url) relay(url)?.mine.push('contacts')
        }
      } catch {
        /* kind 3 content is optional */
      }
    }

    let resolved = 0
    let covered = 0
    for (const pk of follows) {
      const events = this.events(pk)
      const who = person(
        pk,
        events.find((e) => e.kind === 0),
      )
      const urls = new Set<string>()
      const reads = new Set<string>()
      for (const e of events) {
        if (e.kind === 0) continue
        for (const { url, access } of relayEntries(e.kind, e.tags)) {
          const row = relay(url)
          if (!row) continue
          urls.add(url)
          if (e.kind !== RELAYS) continue
          if (access !== 'read') row.writers++
          if (access !== 'write') {
            row.readers++
            reads.add(url)
          }
        }
      }
      if (urls.size) resolved++
      else {
        const hint = listAddress(hints.get(pk))
        if (hint && relay(hint)) urls.add(hint)
      }
      if ([...reads].some((url) => publish.has(url))) covered++
      else for (const url of reads) byUrl.get(url)!.additional++
      for (const url of urls) byUrl.get(url)!.users.push(who)
    }
    const relays = [...byUrl.values()].sort(
      (a, b) =>
        Number(!!b.mine.length) - Number(!!a.mine.length) ||
        b.users.length - a.users.length ||
        a.url.localeCompare(b.url),
    )
    return (this.cached = {
      profile: person(
        this.owner,
        mine.find((e) => e.kind === 0),
      ),
      follows,
      resolved,
      covered,
      relays,
      blocked,
      lists,
    })
  }
}
