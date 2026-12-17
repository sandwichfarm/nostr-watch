// Filter and column presets (#4, #5): built-ins plus user presets with save, rename, delete,
// reorder, pin and export/import as a URL. Versioned local storage; every input is sanitized.
import { emptyFilter, sanitizeNode, type FieldLike, type Group } from './query.ts'

export type FilterPreset = { id: string; name: string; filter: Group; pinned: boolean; builtin?: boolean }
export type ColumnPreset = { id: string; name: string; cols: string[]; builtin?: boolean }
type Doc = { v: 1; filters: FilterPreset[]; columns: ColumnPreset[] }
export const PRESETS_KEY = 'nw.presets.v1'

export const BUILTIN_FILTERS: FilterPreset[] = [
  {
    id: 'online',
    name: 'online',
    pinned: true,
    builtin: true,
    filter: { mode: 'and', items: [{ f: 'state', op: 'in', v: ['online'] }] },
  },
  { id: 'all', name: 'all', pinned: true, builtin: true, filter: emptyFilter() },
  {
    id: 'fast',
    name: 'fast (<400 ms)',
    pinned: true,
    builtin: true,
    filter: { mode: 'and', items: [{ f: 'open', op: 'lt', v: 400 }] },
  },
  {
    id: 'paid',
    name: 'paid',
    pinned: true,
    builtin: true,
    filter: { mode: 'and', items: [{ f: 'paid', op: 'is', v: true }] },
  },
  {
    id: 'auth',
    name: 'auth (nip-42)',
    pinned: true,
    builtin: true,
    filter: { mode: 'and', items: [{ f: 'nips', op: 'all', v: [42] }] },
  },
  {
    id: 'search',
    name: 'search (nip-50)',
    pinned: true,
    builtin: true,
    filter: { mode: 'and', items: [{ f: 'nips', op: 'all', v: [50] }] },
  },
]
export const BUILTIN_COLUMNS: ColumnPreset[] = [
  {
    id: 'default',
    name: 'default',
    builtin: true,
    cols: ['host', 'state', 'open', 'read', 'software', 'nips', 'cc', 'access', 'seen'],
  },
  { id: 'latency', name: 'latency', builtin: true, cols: ['host', 'state', 'open', 'read', 'write', 'seen'] },
  { id: 'compact', name: 'compact', builtin: true, cols: ['host', 'state', 'open', 'software'] },
]

type KV = { getItem(k: string): string | null; setItem(k: string, v: string): void }
const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'preset'
const name = (s: string) => String(s).trim().slice(0, 48) || 'untitled'

export function createPresets<R>(
  storage: KV | null,
  fields: Record<string, FieldLike<R>>,
  columns: readonly string[],
) {
  const load = (): Doc => {
    try {
      const d = JSON.parse(storage?.getItem(PRESETS_KEY) ?? 'null') as Doc | null
      if (!d || d.v !== 1) return { v: 1, filters: [], columns: [] }
      return {
        v: 1,
        filters: (d.filters ?? []).flatMap((p) => {
          const f = sanitizeNode(p.filter, fields)
          return f && 'items' in f
            ? [{ id: slug(p.id), name: name(p.name), filter: f, pinned: !!p.pinned }]
            : []
        }),
        columns: (d.columns ?? []).flatMap((p) => {
          const cols = (p.cols ?? []).filter((c) => columns.includes(c))
          return cols.length ? [{ id: slug(p.id), name: name(p.name), cols }] : []
        }),
      }
    } catch {
      return { v: 1, filters: [], columns: [] }
    }
  }
  let doc = load()
  const save = () => storage?.setItem(PRESETS_KEY, JSON.stringify(doc))
  const uniq = (base: string, taken: string[]) => {
    let id = slug(base)
    for (let i = 2; taken.includes(id); i++) id = `${slug(base)}-${i}`
    return id
  }
  const allFilterIds = () => [...BUILTIN_FILTERS, ...doc.filters].map((p) => p.id)

  return {
    filters: (): FilterPreset[] => [...BUILTIN_FILTERS, ...doc.filters],
    pinned: () => [...BUILTIN_FILTERS, ...doc.filters].filter((p) => p.pinned),
    columnSets: (): ColumnPreset[] => [...BUILTIN_COLUMNS, ...doc.columns],
    saveFilter(n: string, filter: Group): FilterPreset {
      const f = sanitizeNode(filter, fields)
      const p = {
        id: uniq(n, allFilterIds()),
        name: name(n),
        filter: f && 'items' in f ? f : emptyFilter(),
        pinned: true,
      }
      doc.filters.push(p)
      save()
      return p
    },
    rename(id: string, n: string) {
      const p = doc.filters.find((x) => x.id === id) ?? doc.columns.find((x) => x.id === id)
      if (p) p.name = name(n)
      save()
    },
    remove(id: string) {
      doc.filters = doc.filters.filter((p) => p.id !== id)
      doc.columns = doc.columns.filter((p) => p.id !== id)
      save()
    },
    move(id: string, by: number) {
      const i = doc.filters.findIndex((p) => p.id === id)
      const j = i + by
      if (i < 0 || j < 0 || j >= doc.filters.length) return
      const [p] = doc.filters.splice(i, 1)
      doc.filters.splice(j, 0, p!)
      save()
    },
    pin(id: string, on: boolean) {
      const p = doc.filters.find((x) => x.id === id)
      if (p) p.pinned = on
      save()
    },
    saveColumns(n: string, cols: string[]): ColumnPreset | null {
      const ok = cols.filter((c) => columns.includes(c))
      if (!ok.length) return null
      const p = {
        id: uniq(
          n,
          [...BUILTIN_COLUMNS, ...doc.columns].map((x) => x.id),
        ),
        name: name(n),
        cols: ok,
      }
      doc.columns.push(p)
      save()
      return p
    },
    /** Shareable link: the preset travels in the query, so a static page can import it. */
    exportUrl(id: string, base: string): string | null {
      const p = [...BUILTIN_FILTERS, ...doc.filters].find((x) => x.id === id)
      if (!p) return null
      const u = new URL(base)
      u.searchParams.set('import', JSON.stringify({ name: p.name, filter: p.filter }))
      return u.toString()
    },
    importParam(raw: string | null): FilterPreset | null {
      if (!raw || raw.length > 2048) return null
      try {
        const o = JSON.parse(raw) as { name?: string; filter?: unknown }
        const f = sanitizeNode(o.filter, fields)
        if (!f || !('items' in f)) return null
        return this.saveFilter(String(o.name ?? 'imported'), f)
      } catch {
        return null
      }
    },
    _reload() {
      doc = load()
    },
  }
}
