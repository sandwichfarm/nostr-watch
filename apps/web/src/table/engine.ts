// Table engine: inverted index over enum/bool fields, typed filters, free-text search, stable sort.
import { evalNode, isGroup, type Group, type Node } from './query.ts'
import type { Field } from './fields.ts'

export type Sort = { key: string; dir: 'asc' | 'desc' } | null

export const searchQuery = (q = '') => q.trim().toLowerCase().slice(0, 128)

export type Engine<R> = {
  rows: () => R[]
  setRows: (rows: R[]) => void
  run: (q: { filter?: Group; search?: string; sort?: Sort }) => R[]
  index: () => Map<string, Map<string, Set<number>>>
}

const cmp = (a: unknown, b: unknown): number => {
  const na = a === null || a === undefined
  const nb = b === null || b === undefined
  if (na || nb) return na === nb ? 0 : na ? 1 : -1 // nulls always last
  if (Array.isArray(a) && Array.isArray(b)) return a.length - b.length
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return String(a).localeCompare(String(b))
}

type Buckets = Map<string, Set<number>>

/** Candidate rows from top-level AND rules on indexed enum/bool fields (`in` / `is`). */
function candidates(filter: Group, buckets: (key: string) => Buckets | undefined) {
  if (filter.mode !== 'and') return null
  let acc = null as Set<number> | null
  for (const n of filter.items as Node[]) {
    if (isGroup(n) || (n.op !== 'in' && n.op !== 'is')) continue
    const m = buckets(n.f)
    if (!m) continue
    let hit: Set<number> | null = null
    if (n.op === 'in' && Array.isArray(n.v)) {
      if (n.v.length === 1) hit = m.get(String(n.v[0]).toLowerCase()) ?? new Set()
      else {
        hit = new Set()
        for (const v of n.v) for (const i of m.get(String(v).toLowerCase()) ?? []) hit.add(i)
      }
    } else if (n.op === 'is') hit = m.get(String(n.v === true || n.v === 'true')) ?? new Set()
    if (!hit) continue
    const h: Set<number> = hit
    acc = acc ? new Set([...(acc as Set<number>)].filter((i: number) => h.has(i))) : h
  }
  return acc
}

export function createEngine<R>(
  initial: R[],
  fields: Record<string, Field<R>>,
  searchText: (r: R) => string,
): Engine<R> {
  let rows = initial
  // Most queries only need the state index. Build each requested field once
  // per revision and skip revisions entirely while live ordering is held.
  let idx = new Map<string, Buckets>()
  const buckets = (key: string) => {
    const fd = fields[key]
    if (!fd?.indexed) return
    const known = idx.get(key)
    if (known) return known
    const m: Buckets = new Map()
    rows.forEach((r, i) => {
      const v = String(fd.get(r)).toLowerCase()
      if (!m.has(v)) m.set(v, new Set())
      m.get(v)!.add(i)
    })
    idx.set(key, m)
    return m
  }
  return {
    rows: () => rows,
    setRows(next) {
      rows = next
      idx = new Map()
    },
    index() {
      for (const key of Object.keys(fields)) buckets(key)
      return idx
    },
    run({ filter, search, sort }) {
      const cand = filter?.items.length ? candidates(filter, buckets) : null
      const q = searchQuery(search)
      const out: { r: R; i: number }[] = []
      rows.forEach((r, i) => {
        if (cand && !cand.has(i)) return
        if (q && !searchText(r).toLowerCase().includes(q)) return
        if (filter && !evalNode(filter, r, fields)) return
        out.push({ r, i })
      })
      if (sort && fields[sort.key]) {
        const g = fields[sort.key]!.sort ?? fields[sort.key]!.get
        const d = sort.dir === 'desc' ? -1 : 1
        out.sort((a, b) => {
          const va = g(a.r)
          const vb = g(b.r)
          const nullish = (v: unknown) => v === null || v === undefined
          if (nullish(va) || nullish(vb)) return cmp(va, vb) || a.i - b.i
          return d * cmp(va, vb) || a.i - b.i // stable
        })
      }
      return out.map((x) => x.r)
    },
  }
}
