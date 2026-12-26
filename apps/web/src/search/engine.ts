// The site search: MiniSearch finds the relays, operators and software a query names; this module then follows
// what they have in common. A software family brings the relays that run it, an operator brings their relays, and
// a scope ("operators: strfry") turns the answer into one kind of thing, found directly or through the others.
import MiniSearch from 'minisearch'
import { normalizeRelayUrl, relayPath } from '../domain/relay-path.ts'
import { RELAY_STATES, type RelayStateName, type SearchData } from './data.ts'
import { hasFilters, isEmpty, parseQuery, type Kind, type ParsedQuery } from './query.ts'

export interface Hit {
  /** unique in a result list */
  id: string
  kind: Kind
  title: string
  /** a second name: the relay's own name, the operator's NIP-05 */
  sub: string | null
  /** short facts for the row's end: "strfry · DE", "6 relays" */
  meta: string
  href: string
  state?: RelayStateName
}

export interface Group {
  kind: Kind
  label: string
  /** how many there are in all; `hits` may hold fewer */
  total: number
  hits: Hit[]
  /** where the whole set is, when it isn't all shown */
  more?: { id: string; label: string; href: string }
}

export interface Results {
  query: ParsedQuery
  groups: Group[]
}

export interface Search {
  (raw: string): Results
}

interface Doc {
  id: number
  a: string
  b: string
}

const DIRECT = 8 // rows of a kind found by name
const RELATED = 8 // relays shown under the software or operator they belong to
const RELATED_SHARED = 4 // the same, when several families or operators matched
const SCOPED = 50 // rows of a scoped list
const BASES = 3 // how many matches of another kind a scoped search follows

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const shortNpub = (n: string) => `${n.slice(0, 10)}…${n.slice(-4)}`
const fold = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

export function createSearch(data: SearchData): Search {
  const R = data.relays.length
  const O = data.operators.length
  const kindOf = (id: number): Kind => (id < R ? 'relay' : id < R + O ? 'operator' : 'software')

  // relations, both ways
  const relaysOfOp: number[][] = data.operators.map(() => [])
  const relaysOfSw: number[][] = data.software.map(() => [])
  data.relays.forEach((r, i) => {
    if (r[2] >= 0) relaysOfSw[r[2]]!.push(i)
    if (r[3] >= 0) relaysOfOp[r[3]]!.push(i)
  })

  const host = (url: string) => url.replace(/^wss:\/\//, '').replace(/\/$/, '')
  const byUrl = new Map(data.relays.map((r, i) => [normalizeRelayUrl(r[0]) ?? r[0], i]))
  const opName = (j: number) => data.operators[j]![2] ?? shortNpub(data.operators[j]![1])

  /** the name a thing goes by: a query that is exactly it ranks first */
  const primary = (id: number): string =>
    id < R
      ? host(data.relays[id]![0])
      : id < R + O
        ? (data.operators[id - R]![2] ?? '')
        : data.software[id - R - O]![0]

  const mini = new MiniSearch<Doc>({
    fields: ['a', 'b'],
    processTerm: (term) => fold(term) || null,
    searchOptions: {
      prefix: true,
      fuzzy: (term) => (term.length > 4 ? 0.2 : false),
      combineWith: 'AND',
      boost: { a: 2 },
      // a name that is a software family or an operator comes before the relays that merely mention it
      boostDocument: (id) => (kindOf(id as number) === 'software' ? 1.6 : id >= R ? 1.3 : 1),
    },
  })
  const docs: Doc[] = []
  data.relays.forEach((r, i) => docs.push({ id: i, a: host(r[0]), b: r[1] ?? '' }))
  data.operators.forEach((o, j) => o[0] && docs.push({ id: R + j, a: o[2] ?? '', b: o[3] ?? '' }))
  data.software.forEach((s, k) => s[0] && docs.push({ id: R + O + k, a: s[0], b: '' }))
  mini.addAll(docs)

  const relayHit = (i: number): Hit => {
    const r = data.relays[i]!
    return {
      id: `r${i}`,
      kind: 'relay',
      title: host(r[0]),
      sub: r[1] && fold(r[1]) !== fold(host(r[0])) ? r[1] : null,
      meta: [r[2] >= 0 ? data.software[r[2]]![0] : null, r[4]].filter(Boolean).join(' · '),
      href: relayPath(r[0]) ?? `/relays/_/?url=${encodeURIComponent(r[0])}`,
      state: RELAY_STATES[r[5]] ?? 'offline',
    }
  }
  const operatorHit = (j: number, n: number, of?: string): Hit => {
    const o = data.operators[j]!
    return {
      id: `o${j}`,
      kind: 'operator',
      title: opName(j),
      sub: o[3] ?? (o[2] ? shortNpub(o[1]) : null),
      meta: of ? `${plural(n, 'relay')} ${of}` : plural(n, 'relay'),
      href: `/operators/${o[1]}/`,
    }
  }
  const softwareHit = (k: number, n: number, of?: string): Hit => ({
    id: `s${k}`,
    kind: 'software',
    title: data.software[k]![0],
    sub: null,
    meta: of ? `${plural(n, 'relay')} ${of}` : plural(n, 'relay'),
    href: `/software/${data.software[k]![1]}/`,
  })

  return (raw) => {
    const query = parseQuery(raw)
    const groups: Group[] = []
    if (isEmpty(query)) return { query, groups }

    const ok = (i: number): boolean => {
      const r = data.relays[i]!
      return (
        (!query.cc.length || (r[4] != null && query.cc.includes(r[4]))) &&
        query.nips.every((n) => r[6].includes(n))
      )
    }
    const filtered = hasFilters(query)
    const opRelays = (j: number) => (filtered ? relaysOfOp[j]!.filter(ok) : relaysOfOp[j]!)
    const swRelays = (k: number) => (filtered ? relaysOfSw[k]!.filter(ok) : relaysOfSw[k]!)
    const scope = query.scope
    const text = query.text

    // what the words name, per kind, best first
    let relays: number[] = []
    let operators: number[] = []
    let software: number[] = []
    let lookup: string | null = null
    let best: Kind | null = null
    if (text) {
      const key = text.toLowerCase()
      const url = normalizeRelayUrl(key)
      if (/^npub1[a-z0-9]{3,58}$/.test(key) || /^[0-9a-f]{8,64}$/.test(key)) {
        // a key, whole or its start, is the operator and nothing else
        const col = key.startsWith('npub1') ? 1 : 0
        data.operators.forEach((o, j) => o[0] && o[col].startsWith(key) && operators.push(j))
      }
      if (url) {
        const i = byUrl.get(url)
        if (i != null) relays = [i]
        else lookup = url
      }
      if (!operators.length && !url) {
        const exact = fold(text)
        const scored = mini
          .search(text)
          .map((h) => ({
            id: h.id as number,
            score: h.score * (fold(primary(h.id as number)) === exact ? 3 : 1),
          }))
          .sort((x, y) => y.score - x.score)
        for (const h of scored) {
          const kind = kindOf(h.id)
          if (kind === 'relay') relays.push(h.id)
          else if (kind === 'operator') operators.push(h.id - R)
          else software.push(h.id - R - O)
        }
        // Software and operators: the one named exactly, then names that start with what was typed, the one
        // with the most relays first, then the rest as scored. (Array.sort is stable.)
        const tier = (name: string) => {
          const n = fold(name)
          return n === exact ? 0 : n.startsWith(exact) ? 1 : 2
        }
        const byTier =
          (name: (x: number) => string, count: (x: number) => number) => (x: number, y: number) =>
            tier(name(x)) - tier(name(y)) || (tier(name(x)) === 1 ? count(y) - count(x) : 0)
        software.sort(
          byTier(
            (k) => data.software[k]![0],
            (k) => relaysOfSw[k]!.length,
          ),
        )
        operators.sort(
          byTier(
            (j) => data.operators[j]![2] ?? '',
            (j) => relaysOfOp[j]!.length,
          ),
        )
        // A software family or an operator leads unless a relay is clearly the better match: there are many
        // relays, and one that merely mentions the name would otherwise outrank the thing itself.
        const top = (kind: Kind) => scored.find((h) => kindOf(h.id) === kind)?.score ?? 0
        const named: Kind = top('software') >= top('operator') ? 'software' : 'operator'
        best = !scored.length ? null : top(named) >= top('relay') / 2 ? named : 'relay'
      } else best = operators.length ? 'operator' : 'relay'
    }
    relays = relays.filter(ok)
    if (filtered) {
      operators = operators.filter((j) => opRelays(j).length)
      software = software.filter((k) => swRelays(k).length)
    }

    const all = `/relays/?q=${encodeURIComponent(text)}`

    if (!scope) {
      if (!text) {
        // filters alone: the relays that pass
        const pass = data.relays.map((_, i) => i).filter(ok)
        if (pass.length) groups.push(group('relay', 'relays', pass, SCOPED, relayHit))
        return { query, groups }
      }
      const shown = new Set<number>()
      // with a filter on, the software's or operator's own page would show relays the filter left out
      const relatedCap = (n: number) => (filtered ? SCOPED : n > 1 ? RELATED_SHARED : RELATED)
      const related = (list: number[], cap: number) => {
        const fresh = list.filter((i) => !shown.has(i))
        fresh.slice(0, cap).forEach((i) => shown.add(i))
        return fresh
      }
      const blocks: Record<Kind, () => void> = {
        software: () => {
          if (!software.length) return
          groups.push(
            group('software', 'software', software, DIRECT, (k) => softwareHit(k, swRelays(k).length)),
          )
          const k = software[0]!
          const list = related(swRelays(k), relatedCap(software.length))
          if (!list.length) return
          const g = group(
            'relay',
            `relays running ${data.software[k]![0]}`,
            list,
            relatedCap(software.length),
            relayHit,
          )
          if (g.hits.length < g.total && !filtered)
            g.more = {
              id: `more-s${k}`,
              label: `all ${plural(g.total, 'relay')} running ${data.software[k]![0]}`,
              href: `/software/${data.software[k]![1]}/`,
            }
          groups.push(g)
        },
        operator: () => {
          if (!operators.length) return
          groups.push(
            group('operator', operators.length === 1 ? 'operator' : 'operators', operators, DIRECT, (j) =>
              operatorHit(j, opRelays(j).length),
            ),
          )
          const j = operators[0]!
          const cap = operators.length === 1 ? SCOPED : relatedCap(operators.length) // the one operator: all of theirs
          const list = related(opRelays(j), cap)
          if (!list.length) return
          const g = group('relay', `relays operated by ${opName(j)}`, list, cap, relayHit)
          if (g.hits.length < g.total && !filtered)
            g.more = {
              id: `more-o${j}`,
              label: `all ${plural(g.total, 'relay')} operated by ${opName(j)}`,
              href: `/operators/${data.operators[j]![1]}/`,
            }
          groups.push(g)
        },
        relay: () => {
          const list = related(relays, filtered ? SCOPED : DIRECT)
          if (list.length) {
            const g = group('relay', 'relays', list, filtered ? SCOPED : DIRECT, relayHit)
            if (g.hits.length < g.total && !filtered)
              g.more = { id: 'more-r', label: 'more in the relays table', href: all }
            groups.push(g)
          } else if (lookup)
            groups.push({
              kind: 'relay',
              label: 'relays',
              total: 1,
              hits: [
                {
                  id: 'lookup',
                  kind: 'relay',
                  title: host(lookup),
                  sub: 'look this relay up now',
                  meta: '',
                  href: `/relays/_/?url=${encodeURIComponent(lookup)}`,
                },
              ],
            })
        },
      }
      // the kind of the best match leads; the rest keep a fixed order
      const order: Kind[] = ['software', 'operator', 'relay']
      if (best) order.sort((x, y) => Number(y === best) - Number(x === best))
      for (const kind of order) blocks[kind]()
      // an address nobody has reported yet can still be looked up
      if (!groups.length && !lookup && /^[^\s/]+\.[^\s]+$/.test(text)) {
        lookup = normalizeRelayUrl(`wss://${text.toLowerCase()}`)
        blocks.relay()
      }
      return { query, groups }
    }

    // scoped: one kind of thing, named directly, then reached through the other kinds' best matches
    if (scope === 'relay') {
      const seen = new Set<number>()
      const add = (label: string, list: number[]) => {
        const fresh = list.filter((i) => ok(i) && !seen.has(i))
        fresh.forEach((i) => seen.add(i))
        if (fresh.length) groups.push(group('relay', label, fresh, SCOPED, relayHit))
      }
      if (!text)
        add(
          'relays',
          data.relays.map((_, i) => i),
        )
      add('relays', relays)
      for (const j of operators.slice(0, BASES)) add(`relays operated by ${opName(j)}`, relaysOfOp[j]!)
      for (const k of software.slice(0, BASES)) add(`relays running ${data.software[k]![0]}`, relaysOfSw[k]!)
    } else if (scope === 'operator') {
      const seen = new Set<number>()
      const add = (label: string, list: number[], hit: (j: number) => Hit) => {
        const fresh = list.filter((j) => !seen.has(j))
        fresh.forEach((j) => seen.add(j))
        if (fresh.length) groups.push(group('operator', label, fresh, SCOPED, hit))
      }
      const byCount = (count: Map<number, number>) =>
        [...count.keys()].sort((x, y) => count.get(y)! - count.get(x)!)
      if (!text) {
        const count = new Map<number, number>()
        data.operators.forEach((o, j) => o[0] && opRelays(j).length && count.set(j, opRelays(j).length))
        add('operators', byCount(count), (j) => operatorHit(j, count.get(j)!))
      }
      add('operators', operators, (j) => operatorHit(j, opRelays(j).length))
      for (const k of software.slice(0, BASES)) {
        const count = new Map<number, number>()
        for (const i of swRelays(k)) {
          const j = data.relays[i]![3]
          if (j >= 0) count.set(j, (count.get(j) ?? 0) + 1)
        }
        const name = data.software[k]![0]
        add(`operators running ${name}`, byCount(count), (j) => operatorHit(j, count.get(j)!, `on ${name}`))
      }
      for (const i of relays.slice(0, BASES)) {
        const j = data.relays[i]![3]
        if (j >= 0)
          add(`operator of ${host(data.relays[i]![0])}`, [j], (x) => operatorHit(x, opRelays(x).length))
      }
    } else {
      const seen = new Set<number>()
      const add = (label: string, list: number[], hit: (k: number) => Hit) => {
        const fresh = list.filter((k) => !seen.has(k))
        fresh.forEach((k) => seen.add(k))
        if (fresh.length) groups.push(group('software', label, fresh, SCOPED, hit))
      }
      const byCount = (count: Map<number, number>) =>
        [...count.keys()].sort((x, y) => count.get(y)! - count.get(x)!)
      if (!text) {
        const count = new Map<number, number>()
        data.software.forEach((s, k) => s[0] && swRelays(k).length && count.set(k, swRelays(k).length))
        add('software', byCount(count), (k) => softwareHit(k, count.get(k)!))
      }
      add('software', software, (k) => softwareHit(k, swRelays(k).length))
      for (const j of operators.slice(0, BASES)) {
        const count = new Map<number, number>()
        for (const i of opRelays(j)) {
          const k = data.relays[i]![2]
          if (k >= 0) count.set(k, (count.get(k) ?? 0) + 1)
        }
        add(`software run by ${opName(j)}`, byCount(count), (k) => softwareHit(k, count.get(k)!, `of theirs`))
      }
      for (const i of relays.slice(0, BASES)) {
        const k = data.relays[i]![2]
        if (k >= 0)
          add(`software on ${host(data.relays[i]![0])}`, [k], (x) => softwareHit(x, swRelays(x).length))
      }
    }
    return { query, groups }
  }
}

function group(kind: Kind, label: string, list: number[], cap: number, hit: (n: number) => Hit): Group {
  return { kind, label, total: list.length, hits: list.slice(0, cap).map(hit) }
}
