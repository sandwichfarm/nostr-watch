import type { Event, EventTemplate } from 'nostr-tools/pure'
import { normalizeRelayUrl } from '../domain/relay-path.ts'

export const RELAYS = 10002
export const BLOCKED = 10006
export const PRIVATE = 10013
export const SET = 30002
export const FAVORITES = 'favorites'
export const STANDARD = [
  { kind: RELAYS, name: 'read / write relays', description: 'where you publish and receive mentions' },
  { kind: 10050, name: 'inbox relays', description: 'where you receive direct messages' },
  { kind: SET, name: FAVORITES, description: 'your built-in relay set' },
  { kind: 10007, name: 'search relays', description: 'where to search for notes' },
  { kind: 10012, name: 'relay feeds', description: 'relays to browse in your feed' },
  { kind: BLOCKED, name: 'blocked relays', description: 'excluded from local tests and network discovery' },
  { kind: PRIVATE, name: 'private relays', description: 'encrypted to you, excluded from automatic checks' },
  { kind: 10102, name: 'wiki relays', description: 'relays for wiki articles' },
] as const

export type Access = 'both' | 'read' | 'write'
export type Entry = { url: string; access: Access }
export type List = {
  key: string
  kind: number
  identifier: string
  name: string
  description: string
  custom: boolean
  entries: Entry[]
  event?: Event
  /** Only present while the owner explicitly has their encrypted list open. */
  privateTags?: string[][]
}

/** Lists whose relays may be checked automatically: never the blocked or the encrypted ones. */
export const checkable = (list: List) => list.kind !== BLOCKED && list.kind !== PRIVATE
export const listUrls = (lists: List[]): Map<string, string[]> =>
  new Map(lists.filter(checkable).map((l) => [l.key, l.entries.map((e) => e.url)]))

export const tag = (event: Event, name: string) => event.tags.find((t) => t[0] === name)?.[1] ?? ''
export const listKey = (kind: number, identifier = '') => `${kind}:${kind === SET ? identifier : ''}`
const standard = new Map<number, (typeof STANDARD)[number]>(STANDARD.map((item) => [item.kind, item]))

/** Match the WebSocket URL that the browser would use, including zero-padded ports and IPv6. */
export function listAddress(value: unknown): string | null {
  const url = normalizeRelayUrl(value)
  if (!url) return null
  try {
    const parsed = new URL(url)
    return parsed.port === '0' ? null : normalizeRelayUrl(parsed.href)
  } catch {
    return null
  }
}

export function relayEntries(kind: number, tags: string[][]): Entry[] {
  const entries = new Map<string, Access>()
  for (const [name, value, marker] of tags) {
    if (name !== (kind === RELAYS ? 'r' : 'relay')) continue
    const url = listAddress(value)
    if (!url) continue
    const access = kind === RELAYS && (marker === 'read' || marker === 'write') ? marker : 'both'
    const old = entries.get(url)
    entries.set(url, old && old !== access ? 'both' : access)
  }
  return [...entries].map(([url, access]) => ({ url, access }))
}

export function listsFrom(events: Event[]): List[] {
  const result = new Map<string, List>()
  for (const { kind, name, description } of STANDARD) {
    const identifier = kind === SET ? FAVORITES : ''
    const key = listKey(kind, identifier)
    result.set(key, { key, kind, name, description, identifier, custom: false, entries: [] })
  }
  for (const event of events) {
    const kind = event.kind
    if (!standard.has(kind)) continue
    const identifier = kind === SET ? tag(event, 'd') : ''
    if (kind === SET && !identifier) continue
    const key = listKey(kind, identifier)
    const original = result.get(key)
    const custom = kind === SET && identifier !== FAVORITES
    const title = (tag(event, 'title') || identifier).slice(0, 120)
    const name =
      title.normalize('NFKC').trim().toLowerCase() === FAVORITES ? `relay set · ${identifier}` : title
    result.set(key, {
      key,
      kind,
      identifier,
      event,
      custom,
      name: custom ? name : original!.name,
      description: custom
        ? tag(event, 'description').slice(0, 260) || 'custom relay set'
        : original!.description,
      entries: kind === PRIVATE ? [] : relayEntries(kind, event.tags),
    })
  }
  return [...result.values()]
}

function setName(name: string) {
  const clean = name.normalize('NFKC').trim()
  if (!clean || clean.length > 80) throw new Error('choose a name of 1–80 characters')
  if (clean.toLowerCase() === FAVORITES) throw new Error('favorites is a built-in list')
  return clean
}

export function newSet(value: string, lists: List[]): List {
  const name = setName(value)
  const identifier = name.toLowerCase().replace(/\s+/g, '-')
  const key = listKey(SET, identifier)
  if (lists.some((l) => l.key === key || l.name.toLowerCase() === name.toLowerCase()))
    throw new Error('a list already has that name')
  return { key, kind: SET, identifier, custom: true, name, description: 'custom relay set', entries: [] }
}

export function withRelay(list: List, input: string, access: Access = 'both'): List {
  const url = listAddress(input)
  if (!url) throw new Error('enter a relay URL beginning with wss:// or ws://')
  const entry = { url, access: list.kind === RELAYS ? access : ('both' as Access) }
  const entries = list.entries.some((e) => e.url === url)
    ? list.entries.map((e) => (e.url === url ? entry : e))
    : [...list.entries, entry]
  return { ...list, entries }
}

export function withoutRelay(list: List, url: string) {
  return { ...list, entries: list.entries.filter((e) => e.url !== url) }
}

/** Add a selection in one edit. An existing entry keeps its read/write marker. */
export function withRelays(list: List, inputs: readonly string[], access: Access = 'both'): List {
  const entries = [...list.entries]
  const known = new Set(entries.map((entry) => entry.url))
  for (const input of inputs) {
    const url = listAddress(input)
    if (!url) throw new Error('enter a relay URL beginning with wss:// or ws://')
    if (known.has(url)) continue
    known.add(url)
    entries.push({ url, access: list.kind === RELAYS ? access : 'both' })
  }
  return { ...list, entries }
}

export type Cipher = {
  encrypt: (pubkey: string, plaintext: string) => Promise<string>
  decrypt: (pubkey: string, ciphertext: string) => Promise<string>
}

export async function unlock(list: List, owner: string, cipher?: Cipher): Promise<List> {
  if (list.kind !== PRIVATE) return list
  if (!cipher) throw new Error('a signer with NIP-44 support is required')
  const content = list.event?.content
  const tags: unknown = content ? JSON.parse(await cipher.decrypt(owner, content)) : []
  if (!Array.isArray(tags) || !tags.every((t) => Array.isArray(t) && t.every((x) => typeof x === 'string')))
    throw new Error('could not read your encrypted list')
  return { ...list, privateTags: tags, entries: relayEntries(PRIVATE, tags) }
}

/** Only replace recognized relay tags. Preserve extensions, a-tags, descriptions and encrypted content. */
function editedTags(list: List, tags: string[][]): string[][] {
  const label = list.kind === RELAYS ? 'r' : 'relay'
  const remaining: string[][] = []
  const extra = new Map<string, string[]>()
  for (const t of tags) {
    const url = t[0] === label && listAddress(t[1])
    if (!url) remaining.push(t)
    else {
      const tail = t.slice(list.kind === RELAYS ? 3 : 2)
      if (tail.length) extra.set(url, tail)
    }
  }
  for (const entry of list.entries) {
    const tail = extra.get(entry.url) ?? []
    const tag = [label, entry.url]
    if (list.kind === RELAYS && (entry.access !== 'both' || tail.length))
      tag.push(entry.access === 'both' ? '' : entry.access)
    remaining.push([...tag, ...tail])
  }
  return remaining
}

export async function listTemplate(
  list: List,
  owner: string,
  created_at: number,
  cipher?: Cipher,
): Promise<EventTemplate> {
  if (!standard.has(list.kind)) throw new Error('unsupported relay list')
  let tags = list.event?.tags ?? []
  let content = list.event?.content ?? ''
  if (list.kind === PRIVATE) {
    if (!cipher || !list.privateTags) throw new Error('unlock private relays before editing')
    const plain = JSON.stringify(editedTags(list, list.privateTags))
    content = await cipher.encrypt(owner, plain)
    if (!content || content === plain) throw new Error('could not encrypt your list')
    tags = tags.filter((t) => t[0] !== 'relay')
  } else {
    tags = editedTags(list, tags)
    if (list.kind === SET) {
      if (!list.identifier || (list.custom ? list.identifier === FAVORITES : list.identifier !== FAVORITES))
        throw new Error('invalid relay set identifier')
      tags = tags.filter((t) => t[0] !== 'd' && (!list.custom || t[0] !== 'title'))
      if (list.custom) tags.unshift(['title', setName(list.name)])
      tags.unshift(['d', list.identifier])
    }
  }
  return { kind: list.kind, created_at, tags, content }
}

export function deletion(list: List, owner: string, created_at: number): EventTemplate {
  if (!list.custom || list.kind !== SET || list.identifier === FAVORITES || list.event?.pubkey !== owner)
    throw new Error('only your custom sets can be deleted')
  return {
    kind: 5,
    created_at,
    content: '',
    tags: [
      ['a', `${SET}:${owner}:${list.identifier}`],
      ['e', list.event.id],
      ['k', String(SET)],
    ],
  }
}
