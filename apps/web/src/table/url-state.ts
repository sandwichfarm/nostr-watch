// Table state in the URL query (filters, sort, columns, view, preset). Static pages read it client-side.
import { emptyFilter, sanitizeNode, type FieldLike, type Group } from './query.ts'
import type { Sort } from './engine.ts'

export const VIEWS = ['table', 'cards', 'map', 'charts'] as const
export type View = (typeof VIEWS)[number]
export type TableState = {
  filter: Group
  sort: Sort
  cols: string[] | null
  view: View
  preset: string | null
  q: string
}
export const MAX_PARAM = 2048

export const defaultState = (): TableState => ({
  filter: emptyFilter(),
  sort: null,
  cols: null,
  view: 'table',
  preset: null,
  q: '',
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
  if (s.view !== 'table') p.set('view', s.view)
  if (s.preset) p.set('preset', s.preset)
  if (s.q) p.set('q', s.q)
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
  const sort = /^([a-z]{1,24}):(asc|desc)$/.exec(get('sort') ?? '')
  if (sort && fields[sort[1]!]) s.sort = { key: sort[1]!, dir: sort[2] as 'asc' | 'desc' }
  const cols = get('cols')
  if (cols) {
    const ok = cols.split(',').filter((c) => columns.includes(c))
    if (ok.length) s.cols = [...new Set(ok)]
  }
  const view = get('view')
  // one map view hosts monitor-globe, whose own selector picks flat or globe: an old ?view=globe link opens it
  if (view === 'globe') s.view = 'map'
  else if (view && (VIEWS as readonly string[]).includes(view)) s.view = view as View
  const preset = get('preset')
  if (preset && /^[a-z0-9-]{1,40}$/.test(preset)) s.preset = preset
  s.q = (get('q') ?? '').slice(0, 128)
  return s
}
