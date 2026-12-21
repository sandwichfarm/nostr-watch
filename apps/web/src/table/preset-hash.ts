// A preset's identity: a deterministic hash of its normalised content, never its name. Two presets that select
// the same rows the same way (filters) or show the same fields in the same order in the same view (column and
// card field sets) hash alike, so saving, importing or creating a copy is refused (presets.ts).
import { isGroup, type Group, type Node } from './query.ts'

/** ops whose value is a set: order and duplicates carry no meaning */
const SET_OPS = new Set(['in', 'nin', 'all', 'any', 'none'])
const NUMERIC = /^-?\d+(\.\d+)?$/

function scalar(x: unknown): unknown {
  if (typeof x === 'string') {
    const t = x.trim().toLowerCase()
    return NUMERIC.test(t) ? Number(t) : t
  }
  return x
}

/** Sorted-key JSON: the canonical text that gets hashed. */
export function stable(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(stable).join(',')}]`
  if (x && typeof x === 'object')
    return `{${Object.keys(x)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable((x as Record<string, unknown>)[k])}`)
      .join(',')}}`
  return JSON.stringify(x ?? null)
}

function value(op: string, v: unknown): unknown {
  if (op === 'between' && Array.isArray(v)) return v.map(scalar).sort((a, b) => Number(a) - Number(b))
  if (SET_OPS.has(op) || Array.isArray(v)) {
    const xs = (Array.isArray(v) ? v : [v]).map(scalar)
    return [...new Map(xs.map((x) => [stable(x), x])).entries()]
      .sort((a, b) => (a[0] < b[0] ? -1 : 1))
      .map((e) => e[1])
  }
  return scalar(v)
}

type Canon = { f: string; op: string; v: unknown } | { mode: 'and' | 'or'; items: Canon[] }

/**
 * Normalise a filter: rule values trimmed, lower-cased and numeric where they are numbers; set values sorted and
 * de-duplicated; between bounds ordered; nested groups of the same mode flattened (AND and OR are associative);
 * single-item groups unwrapped; duplicate items dropped and the rest sorted (AND and OR are commutative). Empty
 * groups vanish. Returns null for a filter that selects everything.
 */
export function normaliseFilter(n: Node): Canon | null {
  if (!isGroup(n)) return { f: String(n.f).trim(), op: String(n.op).trim(), v: value(String(n.op), n.v) }
  const flat: Canon[] = []
  for (const child of n.items) {
    const c = normaliseFilter(child)
    if (!c) continue
    if ('items' in c && c.mode === n.mode) flat.push(...c.items)
    else flat.push(c)
  }
  const items = [...new Map(flat.map((c) => [stable(c), c])).entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map((e) => e[1])
  if (!items.length) return null
  if (items.length === 1) return items[0]!
  return { mode: n.mode, items }
}

/** cyrb53: a fast, well-mixed 53-bit string hash (sync, no crypto needed for identity). */
function cyrb53(s: string): string {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0')
}

/** A filter preset's identity. */
export const filterHash = (g: Group): string => `f:${cyrb53(stable(normaliseFilter(g)))}`

/** A column set's or card field set's identity: the view and the keys in order (order is what you see). */
export const setHash = (cols: readonly string[], view: 'table' | 'cards' = 'table'): string =>
  `c:${cyrb53(stable({ view, cols: [...new Set(cols.map((c) => c.trim()))] }))}`

/** What a preset can carry besides its filter (presets.ts › PresetView), normalised: absent keys and empty lists
    vanish, so a preset with an empty view hashes like a filter-only one. */
export type ViewLike = {
  layout?: 'table' | 'cards'
  cols?: readonly string[]
  fields?: readonly string[]
  banners?: boolean
}
export function normaliseView(v: ViewLike | null | undefined): Record<string, unknown> | null {
  if (!v) return null
  const out: Record<string, unknown> = {}
  if (v.layout) out.layout = v.layout
  if (v.cols?.length) out.cols = [...new Set(v.cols)]
  if (v.fields) out.fields = [...new Set(v.fields)]
  if (v.banners) out.banners = true
  return Object.keys(out).length ? out : null
}

/** A filter preset's identity with its attached view: the filter hash alone when it carries no view. */
export function presetHash(g: Group, view?: ViewLike | null): string {
  const v = normaliseView(view)
  return v ? `v:${cyrb53(stable({ f: normaliseFilter(g), v }))}` : filterHash(g)
}
