// Filter and column presets (#4, #5): built-ins plus user presets with save, rename, delete,
// reorder, pin and export/import as a URL. Versioned local storage; every input is sanitized.
import { emptyFilter, sanitizeNode, type FieldLike, type Group } from './query.ts'
import { DEFAULT_COLUMNS } from './fields.ts'
import { normaliseView, presetHash, setHash } from './preset-hash.ts'

/** A preset's attached view: how the rows it selects are shown (layout, the table's columns, the cards' fields,
    banner backgrounds). Every key is optional: a preset without a view changes the filter only. The lists are
    stored inline, so deleting the set they came from never breaks the preset, and a share link carries them. */
export type PresetView = { layout?: SetView; cols?: string[]; fields?: string[]; banners?: boolean }
export type FilterPreset = {
  id: string
  name: string
  filter: Group
  pinned: boolean
  builtin?: boolean
  view?: PresetView
}
/** A column set (the table's columns) or, with `view: 'cards'`, a card field set: the views keep separate sets,
    because a card has fixed identity slots (identicon, host, state) and wants few fields, a table many columns. */
export type ColumnPreset = { id: string; name: string; cols: string[]; builtin?: boolean; view?: 'cards' }
export type SetView = 'table' | 'cards'
const viewOf = (p: { view?: string }): SetView => (p.view === 'cards' ? 'cards' : 'table')
/** An untrusted attached view, against the table's column keys: undefined when nothing usable is left. */
export function sanitizeView(raw: unknown, columns: readonly string[]): PresetView | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const o = raw as Record<string, unknown>
  const keys = (v: unknown) =>
    Array.isArray(v)
      ? [...new Set(v.filter((c): c is string => typeof c === 'string' && columns.includes(c)))].slice(0, 80)
      : undefined
  const out: PresetView = {}
  if (o.layout === 'table' || o.layout === 'cards') out.layout = o.layout
  const cols = keys(o.cols)
  if (cols?.length) out.cols = cols
  const fields = keys(o.fields)
  if (fields) out.fields = fields
  if (o.banners === true) out.banners = true
  return normaliseView(out) ? out : undefined
}
const hashOfPreset = (p: Pick<FilterPreset, 'filter' | 'view'>) => presetHash(p.filter, p.view)
/** A save or import that matched an existing preset: that preset, flagged, and nothing stored. */
export type Saved<T> = T & { duplicate?: true }
const hashOfSet = (p: ColumnPreset) => setHash(p.cols, viewOf(p))
/** `unpinned`: the built-ins the visitor took off the bar (built-ins aren't stored, only this exception is).
    Left out when empty. */
type Section = { filters: FilterPreset[]; columns: ColumnPreset[]; unpinned?: string[] }
type Doc = Section & { v: 1 }
/** Stored document: relays presets at the top level (the v1 layout), other tables under `tables[ns]`. */
type RawDoc = {
  v: 1
  filters?: unknown
  columns?: unknown
  unpinned?: unknown
  tables?: Record<string, unknown>
}
export const PRESETS_KEY = 'nw.presets.v1'
export const DEFAULT_NS = 'relays'
const NS_RE = /^[a-z]{1,24}$/

export const RELAY_FILTERS: FilterPreset[] = [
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
    name: 'fast',
    pinned: true,
    builtin: true,
    filter: {
      mode: 'and',
      items: [
        { f: 'state', op: 'in', v: ['online'] },
        { f: 'open', op: 'lt', v: 400 },
      ],
    },
  },
  {
    id: 'community',
    name: 'community · nip-29',
    pinned: true,
    builtin: true,
    filter: { mode: 'and', items: [{ f: 'nips', op: 'all', v: [29] }] },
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
    name: 'auth · nip-42',
    pinned: true,
    builtin: true,
    filter: { mode: 'and', items: [{ f: 'nips', op: 'all', v: [42] }] },
  },
  {
    id: 'search',
    name: 'search · nip-50',
    pinned: true,
    builtin: true,
    filter: { mode: 'and', items: [{ f: 'nips', op: 'all', v: [50] }] },
  },
  ...['tor', 'fips', 'i2p'].map(
    (network): FilterPreset => ({
      id: network,
      name: network,
      pinned: true,
      builtin: true,
      filter: {
        mode: 'and',
        items: [
          { f: 'network', op: 'in', v: [network] },
          { f: 'state', op: 'in', v: ['online'] },
        ],
      },
    }),
  ),
]
export const RELAY_COLUMNS: ColumnPreset[] = [
  {
    id: 'default',
    name: 'default',
    builtin: true,
    cols: [...DEFAULT_COLUMNS],
  },
  {
    id: 'latency',
    name: 'latency',
    builtin: true,
    cols: ['host', 'state', 'open', 'read', 'cc', 'seen', 'last'],
  },
  { id: 'who', name: 'who runs it', builtin: true, cols: ['host', 'operator', 'software', 'cc', 'access'] },
  // card field sets (the cards' identity slots, host and state, are always there)
  {
    id: 'cards-default',
    name: 'default',
    builtin: true,
    view: 'cards',
    cols: ['description', 'open', 'software', 'nips', 'cc', 'access', 'uptime'],
  },
  {
    id: 'cards-compact',
    name: 'compact',
    builtin: true,
    view: 'cards',
    cols: ['open', 'software', 'uptime'],
  },
  {
    id: 'cards-policy',
    name: 'policy',
    builtin: true,
    view: 'cards',
    cols: ['access', 'pow', 'writes', 'maxSubs', 'maxMessage', 'feeAdmission', 'retention'],
  },
]
/** The cards view's default fields (the `cards-default` set). */
export const DEFAULT_CARD_FIELDS = RELAY_COLUMNS.find((p) => p.id === 'cards-default')!.cols

type KV = { getItem(k: string): string | null; setItem(k: string, v: string): void }
const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'preset'
const name = (s: string) => String(s).trim().slice(0, 48) || 'untitled'

export type PresetOptions = {
  /** table namespace; 'relays' keeps the original top-level layout */
  ns?: string
  filters?: FilterPreset[]
  columns?: ColumnPreset[]
}

const readRaw = (storage: KV | null): RawDoc => {
  try {
    const d = JSON.parse(storage?.getItem(PRESETS_KEY) ?? 'null') as RawDoc | null
    return d && typeof d === 'object' && d.v === 1 ? d : { v: 1 }
  } catch {
    return { v: 1 }
  }
}

/** Sanitize one table's section against its fields and column keys. */
export function sanitizeSection<R>(
  raw: unknown,
  fields: Record<string, FieldLike<R>>,
  columns: readonly string[],
  /** ids already taken (built-ins); duplicates get a numeric suffix so keys stay unique */
  reserved: readonly string[] = [],
  /** built-ins: an entry whose content hash matches one of these, or an earlier entry, is dropped (import dedupe) */
  builtins: Section = { filters: [], columns: [] },
): Section {
  const o = (raw && typeof raw === 'object' ? raw : {}) as {
    filters?: unknown
    columns?: unknown
    unpinned?: unknown
  }
  const list = (v: unknown) => (Array.isArray(v) ? v.slice(0, 200) : []) as Record<string, unknown>[]
  const taken = new Set(reserved)
  const unique = (base: string) => {
    let id = base
    for (let i = 2; taken.has(id); i++) id = `${base}-${i}`
    taken.add(id)
    return id
  }
  const sec: Section = {
    filters: list(o.filters).flatMap((p) => {
      const f = p && sanitizeNode(p.filter, fields)
      const view = sanitizeView(p.view, columns)
      return f && 'items' in f
        ? [
            {
              id: slug(String(p.id ?? p.name ?? '')),
              name: name(String(p.name ?? '')),
              filter: f,
              pinned: !!p.pinned,
              ...(view ? { view } : {}),
            },
          ]
        : []
    }),
    columns: list(o.columns).flatMap((p) => {
      const cols = (Array.isArray(p?.cols) ? p.cols : []).filter(
        (c): c is string => typeof c === 'string' && columns.includes(c),
      )
      return cols.length
        ? [
            {
              id: slug(String(p.id ?? p.name ?? '')),
              name: name(String(p.name ?? '')),
              cols: [...new Set(cols)],
              ...(viewOf(p) === 'cards' ? { view: 'cards' as const } : {}),
            },
          ]
        : []
    }),
  }
  const seen = new Set([...builtins.filters.map(hashOfPreset), ...builtins.columns.map(hashOfSet)])
  const fresh = (h: string) => !seen.has(h) && !!seen.add(h)
  sec.filters = sec.filters.filter((p) => fresh(hashOfPreset(p)))
  sec.columns = sec.columns.filter((p) => fresh(hashOfSet(p)))
  for (const p of [...sec.filters, ...sec.columns]) p.id = unique(p.id)
  const off = Array.isArray(o.unpinned) ? o.unpinned : []
  const unpinned = builtins.filters.map((p) => p.id).filter((id) => off.includes(id))
  if (unpinned.length) sec.unpinned = unpinned
  return sec
}

export function createPresets<R>(
  storage: KV | null,
  fields: Record<string, FieldLike<R>>,
  columns: readonly string[],
  opts: PresetOptions = {},
) {
  const ns = opts.ns && NS_RE.test(opts.ns) ? opts.ns : DEFAULT_NS
  const BUILTIN_FILTERS = opts.filters ?? (ns === DEFAULT_NS ? RELAY_FILTERS : [])
  const BUILTIN_COLUMNS = opts.columns ?? (ns === DEFAULT_NS ? RELAY_COLUMNS : [])
  const load = (): Doc => {
    const raw = readRaw(storage)
    const sec = ns === DEFAULT_NS ? raw : raw.tables?.[ns]
    return {
      v: 1,
      ...sanitizeSection(
        sec,
        fields,
        columns,
        [...BUILTIN_FILTERS, ...BUILTIN_COLUMNS].map((p) => p.id),
        { filters: BUILTIN_FILTERS, columns: BUILTIN_COLUMNS },
      ),
    }
  }
  let doc = load()
  const save = () => {
    // re-read so other tables' sections (possibly written by another island) survive
    const raw = readRaw(storage)
    // an undefined `unpinned` replaces the stored one, and JSON leaves it out
    const mine = { filters: doc.filters, columns: doc.columns, unpinned: doc.unpinned }
    const next: RawDoc =
      ns === DEFAULT_NS ? { ...raw, ...mine } : { ...raw, tables: { ...(raw.tables ?? {}), [ns]: mine } }
    try {
      storage?.setItem(PRESETS_KEY, JSON.stringify(next))
    } catch {
      /* quota or privacy mode */
    }
  }
  const uniq = (base: string, taken: string[]) => {
    let id = slug(base)
    for (let i = 2; taken.includes(id); i++) id = `${slug(base)}-${i}`
    return id
  }
  const allFilterIds = () => [...BUILTIN_FILTERS, ...doc.filters].map((p) => p.id)

  /** the built-ins as the visitor pinned them (copies: the constants are shared with the static page) */
  const builtinFilters = () =>
    BUILTIN_FILTERS.map((p) => (doc.unpinned?.includes(p.id) ? { ...p, pinned: false } : p))

  return {
    filters: (): FilterPreset[] => [...builtinFilters(), ...doc.filters],
    pinned: () => [...builtinFilters(), ...doc.filters].filter((p) => p.pinned),
    /** the sets for one view: table column sets (the default) or card field sets */
    columnSets: (view: SetView = 'table'): ColumnPreset[] =>
      [...BUILTIN_COLUMNS, ...doc.columns].filter((p) => viewOf(p) === view),
    /** The preset (built-in or yours) whose filter and attached view match these, whatever its name. */
    duplicateOf(filter: Group, view?: PresetView | null): FilterPreset | undefined {
      const f = sanitizeNode(filter, fields)
      const h = presetHash(f && 'items' in f ? f : emptyFilter(), sanitizeView(view, columns))
      return [...BUILTIN_FILTERS, ...doc.filters].find((p) => hashOfPreset(p) === h)
    },
    /** The column or card field set whose content matches, whatever its name. */
    duplicateSetOf(cols: string[], view: SetView = 'table'): ColumnPreset | undefined {
      const h = setHash(cols, view)
      return [...BUILTIN_COLUMNS, ...doc.columns].find((p) => hashOfSet(p) === h)
    },
    /** Saves a filter preset; a copy of an existing one is refused: that one comes back, flagged `duplicate`. */
    saveFilter(n: string, filter: Group, view?: PresetView | null): Saved<FilterPreset> {
      const f = sanitizeNode(filter, fields)
      const dup = this.duplicateOf(filter, view)
      if (dup) return { ...dup, duplicate: true }
      const v = sanitizeView(view, columns)
      const p: FilterPreset = {
        id: uniq(n, allFilterIds()),
        name: name(n),
        filter: f && 'items' in f ? f : emptyFilter(),
        pinned: true,
        ...(v ? { view: v } : {}),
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
    /** Attach a view to one of your presets (null detaches it). Refused, with the matching preset returned, when
        the result would copy another preset. Built-ins keep their filter-only shape. */
    attach(id: string, view: PresetView | null): FilterPreset | undefined {
      const p = doc.filters.find((x) => x.id === id)
      if (!p) return undefined
      const v = sanitizeView(view, columns)
      const h = presetHash(p.filter, v)
      const clash = [...BUILTIN_FILTERS, ...doc.filters].find((x) => x !== p && hashOfPreset(x) === h)
      if (clash) return clash
      if (v) p.view = v
      else delete p.view
      save()
      return undefined
    },
    pin(id: string, on: boolean) {
      if (BUILTIN_FILTERS.some((x) => x.id === id)) {
        const off = (doc.unpinned ?? []).filter((x) => x !== id)
        if (!on) off.push(id)
        doc.unpinned = off.length ? off : undefined
      }
      const p = doc.filters.find((x) => x.id === id)
      if (p) p.pinned = on
      save()
    },
    saveColumns(n: string, cols: string[], view: SetView = 'table'): Saved<ColumnPreset> | null {
      const ok = cols.filter((c) => columns.includes(c))
      if (!ok.length) return null
      const dup = this.duplicateSetOf(ok, view)
      if (dup) return { ...dup, duplicate: true }
      const p = {
        id: uniq(
          n,
          [...BUILTIN_COLUMNS, ...doc.columns].map((x) => x.id),
        ),
        name: name(n),
        cols: ok,
        ...(view === 'cards' ? { view: 'cards' as const } : {}),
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
      u.searchParams.set(
        'import',
        JSON.stringify({ name: p.name, filter: p.filter, ...(p.view ? { view: p.view } : {}) }),
      )
      return u.toString()
    },
    importParam(raw: string | null): Saved<FilterPreset> | null {
      if (!raw || raw.length > 4096) return null
      try {
        const o = JSON.parse(raw) as { name?: string; filter?: unknown; view?: unknown }
        const f = sanitizeNode(o.filter, fields)
        if (!f || !('items' in f)) return null
        return this.saveFilter(String(o.name ?? 'imported'), f, sanitizeView(o.view, columns))
      } catch {
        return null
      }
    },
    _reload() {
      doc = load()
    },
  }
}

/** Back-compat names for the relays built-ins. */
export const BUILTIN_FILTERS = RELAY_FILTERS
export const BUILTIN_COLUMNS = RELAY_COLUMNS
