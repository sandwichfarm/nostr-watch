// What a visitor typed, read as: an optional scope ("operators: strfry"), filters ("nip:42 cc:de") and the words.

export type Kind = 'relay' | 'operator' | 'software'

/** A scope says which kind of thing the results are. Every scope has a long name and shorthands. */
export const SCOPES: readonly { kind: Kind; names: readonly string[]; about: string }[] = [
  { kind: 'relay', names: ['relays', 'relay', 'r'], about: 'only relays' },
  { kind: 'operator', names: ['operators', 'operator', 'ops', 'op', 'o'], about: 'only operators' },
  { kind: 'software', names: ['software', 'sw', 's'], about: 'only software' },
]

export type FilterKey = 'nip' | 'cc'
/** A filter narrows the relays that count, and with them the operators and software found through relays. */
export const FILTERS: readonly {
  key: FilterKey
  names: readonly string[]
  about: string
  example: string
}[] = [
  { key: 'nip', names: ['nips', 'nip', 'n'], about: 'relays that support a NIP', example: '42' },
  { key: 'cc', names: ['country', 'cc', 'c'], about: 'relays in a country', example: 'de' },
]

export interface ParsedQuery {
  scope: Kind | null
  nips: number[]
  cc: string[]
  text: string
}

const scopeOf = new Map(SCOPES.flatMap((s) => s.names.map((n) => [n, s.kind] as const)))
const filterOf = new Map(FILTERS.flatMap((f) => f.names.map((n) => [n, f.key] as const)))

// a modifier is a known name and a colon. "wss://relay.example" and "relay.example:7777" aren't: the name before
// the colon isn't one of ours, and a "//" after the colon is always an address.
const HEAD = /^([a-z]+)\s*:(?!\/\/)\s*/i
const INLINE = /^([a-z]+):(?!\/\/)(\S+)$/i

function addFilter(q: ParsedQuery, key: FilterKey, value: string): void {
  for (const part of value.split(',')) {
    if (key === 'nip') {
      const n = Number(part.replace(/^nip-?/i, ''))
      if (part && Number.isInteger(n) && n >= 0 && !q.nips.includes(n)) q.nips.push(n)
    } else {
      const cc = part.toUpperCase()
      if (/^[A-Z]{2}$/.test(cc) && !q.cc.includes(cc)) q.cc.push(cc)
    }
  }
}

export function parseQuery(raw: string): ParsedQuery {
  const q: ParsedQuery = { scope: null, nips: [], cc: [], text: '' }
  let rest = raw.trim().slice(0, 256)
  // modifiers at the start may have a space after the colon: "o: strfry", "nip: 42 cc: de"
  for (;;) {
    const m = HEAD.exec(rest)
    if (!m) break
    const name = m[1]!.toLowerCase()
    const scope = scopeOf.get(name)
    const filter = filterOf.get(name)
    if (scope && !q.scope) {
      q.scope = scope
      rest = rest.slice(m[0].length)
    } else if (filter) {
      const value = /^\S*/.exec(rest.slice(m[0].length))![0]
      addFilter(q, filter, value)
      rest = rest.slice(m[0].length + value.length).trimStart()
    } else break
  }
  // later ones are written tight: "strfry nip:42"
  const words: string[] = []
  for (const word of rest.split(/\s+/).filter(Boolean)) {
    const m = INLINE.exec(word)
    const filter = m && filterOf.get(m[1]!.toLowerCase())
    if (m && filter) addFilter(q, filter, m[2]!)
    else words.push(word)
  }
  q.text = words.join(' ')
  return q
}

export const hasFilters = (q: ParsedQuery): boolean => q.nips.length > 0 || q.cc.length > 0
export const isEmpty = (q: ParsedQuery): boolean => !q.scope && !hasFilters(q) && !q.text
