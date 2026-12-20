// Typed filter rules and AND/OR groups (tables.md, mockup note #4). Pure, no DOM.
export type FieldType = 'num' | 'enum' | 'text' | 'bool' | 'nips' | 'date'

export const OPS: Record<FieldType, readonly string[]> = {
  num: ['lt', 'le', 'gt', 'ge', 'eq', 'between'],
  enum: ['in', 'nin'],
  text: ['has', 'pre', 'suf', 'glob'],
  bool: ['is'],
  nips: ['all', 'any', 'none'],
  date: ['within', 'older'],
}

export type Rule = { f: string; op: string; v: unknown }
export type Group = { mode: 'and' | 'or'; items: Node[] }
export type Node = Rule | Group

export const isGroup = (n: Node): n is Group => 'items' in n
export const emptyFilter = (): Group => ({ mode: 'and', items: [] })
export const countRules = (n: Node): number =>
  isGroup(n) ? n.items.reduce((a, i) => a + countRules(i), 0) : 1

/** Glob with `*` and `?` only, escaped and length-capped: no user-supplied regex ever runs. */
export function globRe(p: string): RegExp {
  const esc = p
    .slice(0, 64)
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.')
  return new RegExp(`^${esc}$`, 'i')
}

const UNIT_S: Record<string, number> = { m: 60, h: 3600, d: 86400 }
/** "15m" | "6h" | "2d" → seconds; null if malformed. */
export function durationS(v: unknown): number | null {
  const m = /^(\d{1,4})([mhd])$/.exec(String(v))
  return m ? Number(m[1]) * UNIT_S[m[2]!]! : null
}

const nums = (v: unknown): number[] => (Array.isArray(v) ? v : [v]).map(Number).filter(Number.isFinite)

/** Test one rule against an already-extracted field value. Unknown operators match nothing. */
export function testValue(type: FieldType, op: string, v: unknown, value: unknown): boolean {
  switch (type) {
    case 'num': {
      if (typeof value !== 'number') return false
      const range = Array.isArray(v) ? nums(v) : null
      const a = range ? range[0] : Number(v)
      if (a === undefined || !Number.isFinite(a)) return false
      if (op === 'lt') return value < a
      if (op === 'le') return value <= a
      if (op === 'gt') return value > a
      if (op === 'ge') return value >= a
      if (op === 'eq') return value === a
      if (op === 'between') {
        const b = range?.[1]
        return b !== undefined && value >= Math.min(a, b) && value <= Math.max(a, b)
      }
      return false
    }
    case 'enum': {
      const key = String(value).toLowerCase()
      const hit = Array.isArray(v)
        ? v.some((x) => String(x).toLowerCase() === key)
        : String(v).toLowerCase() === key
      return op === 'in' ? hit : op === 'nin' ? !hit : false
    }
    case 'text': {
      const s = String(value ?? '').toLowerCase()
      const q = String(v ?? '').toLowerCase()
      if (op === 'has') return s.includes(q)
      if (op === 'pre') return s.startsWith(q)
      if (op === 'suf') return s.endsWith(q)
      if (op === 'glob') return globRe(q).test(s)
      return false
    }
    case 'bool':
      return op === 'is' && Boolean(value) === (v === true || v === 'true')
    case 'nips': {
      const have = Array.isArray(value) ? value : []
      const want = nums(v)
      if (op === 'all') return want.every((n) => have.includes(n))
      if (op === 'any') return want.some((n) => have.includes(n))
      if (op === 'none') return !want.some((n) => have.includes(n))
      return false
    }
    case 'date': {
      const s = durationS(v)
      if (s === null || typeof value !== 'number') return false
      return op === 'within' ? value <= s : op === 'older' ? value > s : false
    }
  }
}

export type FieldLike<R> = { type: FieldType; get: (r: R) => unknown }

export function evalNode<R>(node: Node, row: R, fields: Record<string, FieldLike<R>>): boolean {
  if (isGroup(node)) {
    if (node.items.length === 0) return true
    return node.mode === 'or'
      ? node.items.some((n) => evalNode(n, row, fields))
      : node.items.every((n) => evalNode(n, row, fields))
  }
  const fd = fields[node.f]
  if (!fd || !OPS[fd.type].includes(node.op)) return false
  return testValue(fd.type, node.op, node.v, fd.get(row))
}

/** Drop rules on unknown fields or with invalid operators; cap depth and size. */
export function sanitizeNode<R>(n: unknown, fields: Record<string, FieldLike<R>>, depth = 0): Node | null {
  if (!n || typeof n !== 'object' || depth > 4) return null
  const o = n as Record<string, unknown>
  if (Array.isArray(o.items)) {
    const items = o.items
      .slice(0, 32)
      .map((i) => sanitizeNode(i, fields, depth + 1))
      .filter((x): x is Node => x !== null)
    return { mode: o.mode === 'or' ? 'or' : 'and', items }
  }
  const f = String(o.f ?? '')
  const fd = fields[f]
  if (!fd || !OPS[fd.type].includes(String(o.op))) return null
  const v = Array.isArray(o.v) ? o.v.slice(0, 32) : typeof o.v === 'string' ? o.v.slice(0, 128) : o.v
  return { f, op: String(o.op), v }
}

export function describeRule(r: Rule, label = r.f): string {
  const v = Array.isArray(r.v) ? r.v.join(', ') : String(r.v)
  return `${label} ${r.op} ${v}`
}

/** Operator wording (mockups js/table.js › OPS). */
export const OP_LABEL: Record<string, string> = {
  lt: '<',
  le: '≤',
  gt: '>',
  ge: '≥',
  eq: '=',
  between: 'between',
  in: 'is any of',
  nin: 'is none of',
  has: 'contains',
  pre: 'starts with',
  suf: 'ends with',
  glob: 'matches',
  is: 'is',
  all: 'has all of',
  any: 'has any of',
  none: 'lacks',
  within: 'within last',
  older: 'older than',
}

/** A rule as the filter chip reads it (mockups js/table.js › describeRule), e.g. "state is any of online". */
export function ruleText(r: Rule, label = r.f): string {
  const v = r.v
  const val =
    r.op === 'between' && Array.isArray(v) ? `${v[0]}–${v[1]}` : Array.isArray(v) ? v.join(', ') : String(v)
  return `${label.replace(/ \(.*\)$/, '')} ${OP_LABEL[r.op] ?? r.op} ${val}`
}
