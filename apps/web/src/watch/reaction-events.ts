import type { Event, EventTemplate } from 'nostr-tools/pure'
import { publicImageUrl } from '../security/sanitize.ts'

export type Reaction = { content: string; emoji?: string[] }

const SHORTCODE = /^[A-Za-z0-9_-]{1,128}$/
const SET_ADDRESS = /^30030:[a-f0-9]{64}:[\s\S]*$/
// Bound the public picker and the number of retained sets/queries. Individual
// packs can still contribute thousands of distinct custom emoji.
const MAX_CHOICES = 2048
const MAX_SETS = 256
const MAX_URL = 2048
const MAX_ADDRESS = 1100

function validAddress(value: string | undefined): value is string {
  return value !== undefined && value.length <= MAX_ADDRESS && SET_ADDRESS.test(value)
}

function emojiImage(url: string | undefined): url is string {
  if (!url || url.length > MAX_URL || !/^https:\/\//i.test(url) || /[\s\u0000-\u001f\u007f"'<>\\]/u.test(url))
    return false
  if (!URL.canParse(url) || !publicImageUrl(url)) return false
  const parsed = new URL(url)
  return !parsed.username && !parsed.password
}

function customEmoji(tag: string[], address?: string): Reaction | null {
  const [name, shortcode, url, pointer] = tag
  if (name !== 'emoji' || !shortcode || !SHORTCODE.test(shortcode) || !emojiImage(url)) return null
  const emoji = ['emoji', shortcode, url]
  const set = address ?? pointer
  if (validAddress(set)) emoji.push(set)
  return { content: `:${shortcode}:`, emoji }
}

// The string property recognizes complete emoji sequences, including flags
// and ZWJ sequences. Older browsers lacking the v flag use the Unicode emoji
// sequence grammar instead of making the whole module fail to load.
const rgiEmoji = (() => {
  try {
    return new RegExp('^\\p{RGI_Emoji}$', 'v')
  } catch {
    return undefined
  }
})()
const emojiPart = String.raw`(?![0-9#*]|\p{Regional_Indicator})\p{Emoji}\uFE0F?(?:\p{Emoji_Modifier})?`
const emojiSequence = new RegExp(
  String.raw`^(?:[0-9#*]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|${emojiPart}(?:\u200D${emojiPart})*|\u{1F3F4}[\u{E0020}-\u{E007E}]+\u{E007F})$`,
  'u',
)

function unicodeEmoji(content: string): boolean {
  if (!content || content.length > 128) return false
  if (!rgiEmoji) return emojiSequence.test(content)
  if (rgiEmoji.test(content)) return true
  // Accept common minimally qualified forms such as ❤, 1⃣ and 🧑‍⚕.
  const qualified = content
    .replace(/(\p{Extended_Pictographic})\uFE0F/gu, (sequence, symbol: string) =>
      /\p{Emoji_Presentation}/u.test(symbol) ? symbol : sequence,
    )
    .replace(/\p{Emoji}(?!\uFE0F)/gu, (symbol) =>
      /\p{Emoji_Presentation}/u.test(symbol) ? symbol : `${symbol}\uFE0F`,
    )
  return rgiEmoji.test(qualified)
}

/** NIP-25 kind 17, using the NIP-73 web content identifier. */
export function reactionTemplate(target: string, choice: Reaction, now: number): EventTemplate {
  const tags = [
    ['k', 'web'],
    ['i', target],
  ]
  if (choice.emoji) tags.push([...choice.emoji])
  return { kind: 17, created_at: now, content: choice.content, tags }
}

/** Decode a verified external-content reaction addressed to this page. */
export function readReaction(event: Event, targets: readonly string[]): Reaction | null {
  if (
    event.kind !== 17 ||
    event.content.length > 130 ||
    !event.tags.some(([name, value]) => name === 'k' && value === 'web') ||
    !event.tags.some(([name, value]) => name === 'i' && targets.includes(value))
  ) {
    return null
  }
  if (event.content === '' || event.content === '+') return { content: '❤️' }
  if (event.content === '-') return { content: '👎' }
  if (unicodeEmoji(event.content)) return { content: event.content }
  const shortcode = event.content.slice(1, -1)
  if (!SHORTCODE.test(shortcode) || event.content !== `:${shortcode}:`) return null
  const matching = event.tags.filter(([name, value]) => name === 'emoji' && value === shortcode)
  return matching.length === 1 ? customEmoji(matching[0]) : null
}

type Pack = { id: string; created_at: number; choices: Reaction[] }

function newer(event: Event, old?: Pack): boolean {
  return (
    !old || event.created_at > old.created_at || (event.created_at === old.created_at && event.id < old.id)
  )
}

// Different packs can use the same shortcode for different images.
export function reactionKey({ content, emoji }: Reaction): string {
  return emoji ? `${emoji[1]}:${emoji[2]}` : content
}

function addEmoji(choices: Map<string, Reaction>, reaction: Reaction) {
  const key = reactionKey(reaction)
  const previous = choices.get(key)
  if (!previous || (!previous.emoji?.[3] && reaction.emoji?.[3])) choices.set(key, reaction)
}

function pack(event: Event, address?: string): Pack {
  const choices = new Map<string, Reaction>()
  for (const tag of event.tags) {
    const reaction = customEmoji(tag, address)
    if (reaction) addEmoji(choices, reaction)
    if (choices.size >= MAX_CHOICES) break
  }
  return { id: event.id, created_at: event.created_at, choices: [...choices.values()] }
}

/** Public NIP-51 preferred emoji and authored/referenced sets for one account. */
export class EmojiLibrary {
  private preferred?: Pack
  private refs = new Set<string>()
  private sets = new Map<string, Pack>()
  private readonly ownerPrefix: string

  constructor(private readonly owner: string) {
    this.ownerPrefix = `30030:${owner}:`
  }

  ingest(event: Event): boolean {
    if (event.kind === 10030) {
      if (event.pubkey !== this.owner || !newer(event, this.preferred)) return false
      this.preferred = pack(event)
      this.refs = new Set()
      for (const [name, value] of event.tags) {
        if (name === 'a' && validAddress(value)) this.refs.add(value)
        if (this.refs.size >= MAX_SETS) break
      }
      for (const address of this.sets.keys()) {
        if (!address.startsWith(this.ownerPrefix) && !this.refs.has(address)) this.sets.delete(address)
      }
      return true
    }
    if (event.kind !== 30030) return false
    const d = event.tags.find(([name]) => name === 'd')?.[1]
    if (d === undefined) return false
    const address = `30030:${event.pubkey}:${d}`
    if (!validAddress(address)) return false
    const own = address.startsWith(this.ownerPrefix)
    if (!own && !this.refs.has(address)) return false
    const previous = this.sets.get(address)
    if (!newer(event, previous)) return false
    if (
      own &&
      !previous &&
      [...this.sets.keys()].filter((key) => key.startsWith(this.ownerPrefix)).length >= MAX_SETS
    )
      return false
    this.sets.set(address, pack(event, address))
    return true
  }

  references(): string[] {
    return [...this.refs]
  }

  choices(): Reaction[] {
    const choices = new Map<string, Reaction>()
    const addresses = new Set([...this.refs, ...[...this.sets.keys()].sort()])
    const packs = [this.preferred, ...[...addresses].map((address) => this.sets.get(address))]
    for (const p of packs) {
      for (const reaction of p?.choices ?? []) {
        addEmoji(choices, reaction)
        if (choices.size >= MAX_CHOICES) return [...choices.values()]
      }
    }
    return [...choices.values()]
  }
}
