// Table state in the URL query (filters, sort, columns, card fields, view, preset). Static pages read it client-side.
import { emptyFilter, sanitizeNode, type FieldLike, type Group } from './query.ts'
import type { Sort } from './engine.ts'

export const VIEWS = ['table', 'cards', 'map', 'charts'] as const
export type View = (typeof VIEWS)[number]
export type TableState = {
  filter: Group
  sort: Sort
  cols: string[] | null
  /** the cards view's field set (its own, separate from the table's columns) */
  fields: string[] | null
  view: View
  preset: string | null
  q: string
  /** the relays' NIP-11 banners as faint row and card backgrounds */
  banners: boolean
}
export const MAX_PARAM = 2048

export const defaultState = (): TableState => ({
  filter: emptyFilter(),
  sort: null,
  cols: null,
  fields: null,
  view: 'table',
  preset: null,
  q: '',
  banners: false,
})

const b64e = (s: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(s)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
const b64d = (s: string) =>
  new TextDecoder().decode(
    Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)),
  )

export function encodeState(s: TableState): URLSearchParams {
  const p = new URLSearchParams()
  if (s.filter.items.length) p.set('f', b64e(JSON.stringify(s.filter)))
  if (s.sort) p.set('sort', `${s.sort.key}:${s.sort.dir}`)
  if (s.cols) p.set('cols', s.cols.join(','))
  if (s.fields) p.set('fields', s.fields.join(','))
  if (s.view !== 'table') p.set('view', s.view)
  if (s.preset) p.set('preset', s.preset)
  if (s.q) p.set('q', s.q)
  if (s.banners) p.set('bg', '1')
  return p
}

/** Parse untrusted query params. Unknown fields and columns are dropped; oversize values are ignored. */
export function decodeState<R>(
  params: URLSearchParams,
  fields: Record<string, FieldLike<R>>,
  columns: readonly string[],
): TableState {
  const s = defaultState()
  const get = (k: string) => {
    const v = params.get(k)
    return v !== null && v.length <= MAX_PARAM ? v : null
  }
  const f = get('f')
  if (f) {
    try {
      const n = sanitizeNode(JSON.parse(b64d(f)), fields)
      if (n && 'items' in n) s.filter = n
    } catch {
      /* ignore malformed */
    }
  }
  const sort = /^([a-zA-Z][a-zA-Z0-9]{0,23}):(asc|desc)$/.exec(get('sort') ?? '')
  if (sort && fields[sort[1]!]) s.sort = { key: sort[1]!, dir: sort[2] as 'asc' | 'desc' }
  const keys = (k: 'cols' | 'fields') => {
    const v = get(k)
    const ok = v ? v.split(',').filter((c) => columns.includes(c)) : []
    return ok.length ? [...new Set(ok)] : null
  }
  s.cols = keys('cols')
  // an empty card field set is meaningful (identity only): `fields=` keeps it
  s.fields = params.get('fields') === '' ? [] : keys('fields')
  const view = get('view')
  // one map view hosts monitor-globe, whose own selector picks flat or globe: an old ?view=globe link opens it
  if (view === 'globe') s.view = 'map'
  else if (view && (VIEWS as readonly string[]).includes(view)) s.view = view as View
  const preset = get('preset')
  if (preset && /^[a-z0-9-]{1,40}$/.test(preset)) s.preset = preset
  s.q = (get('q') ?? '').slice(0, 128)
  s.banners = get('bg') === '1'
  return s
}

/** The query keys that carry table state (and a preset import): a URL with any of them is a deliberate view. */
export const STATE_KEYS = ['f', 'sort', 'cols', 'fields', 'view', 'preset', 'q', 'bg', 'import'] as const
export const hasState = (p: URLSearchParams) => STATE_KEYS.some((k) => p.has(k))

type KV = {
  getItem(k: string): string | null
  setItem(k: string, v: string): void
  removeItem?(k: string): void
}
/** Where the last way a visitor looked at a table is kept, per table. */
export const rememberKey = (ns: string) => `nw.view.${ns}.v1`

/**
 * The state a table opens with: the URL's when it carries any (a shared link always wins), else the one the visitor
 * left the table in last time, else nothing (the table's defaults). Returns query params for decodeState.
 */
export function openingParams(url: URLSearchParams, storage: KV | null, ns: string): URLSearchParams {
  if (hasState(url)) return url
  try {
    const saved = storage?.getItem(rememberKey(ns))
    if (saved && saved.length <= 8192) return new URLSearchParams(saved)
  } catch {
    /* storage blocked */
  }
  return url
}

/** Keep the table's current state for the next visit (an empty state forgets it). */
export function rememberState(storage: KV | null, ns: string, params: URLSearchParams) {
  try {
    const q = params.toString()
    if (q) storage?.setItem(rememberKey(ns), q)
    else storage?.removeItem?.(rememberKey(ns))
  } catch {
    /* quota or privacy mode */
  }
}
