// Preference store: validated, persisted (localStorage), URL-overridable, observable, exportable.
// Framework-free; Svelte islands wrap it (`$state` from subscribe) and the status-bar popover and the
// preferences page share this one instance, so they can never disagree.
import {
  coerce,
  coerceJson,
  defaults,
  defOf,
  jsonDefOf,
  JSON_REGISTRY,
  REGISTRY,
  type PrefKey,
  type Prefs,
} from './registry'

export const STORAGE_KEY = 'nw.prefs.v1'
export const EXPORT_KIND = 'nostr.watch/preferences'

type KV = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
type Listener = (prefs: Readonly<Prefs>, changed: PrefKey[]) => void

export interface PrefsStore {
  get<K extends PrefKey>(key: K): Prefs[K]
  all(): Readonly<Prefs>
  set<K extends PrefKey>(key: K, value: unknown): boolean
  reset(key?: PrefKey): void
  subscribe(fn: Listener): () => void
  /** keys currently forced by the URL for this visit only (not persisted) */
  overridden(): PrefKey[]
  /** the visitor's own choices, without this visit's URL overrides (what the preferences rows show) */
  persisted(): Readonly<Prefs>
  exportJson(): string
  importJson(text: string): { applied: string[]; rejected: string[] }
}

function readStored(storage: KV | null): Partial<Prefs> {
  try {
    const raw = storage?.getItem(STORAGE_KEY)
    const obj = raw ? JSON.parse(raw) : null
    return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {}
  } catch {
    return {}
  }
}

export function createPrefsStore({
  storage = null,
  search = '',
}: { storage?: KV | null; search?: string } = {}): PrefsStore {
  const persisted = defaults()
  for (const [k, v] of Object.entries(readStored(storage))) {
    const def = defOf(k)
    const ok = def && coerce(def, v)
    if (def && ok !== undefined) (persisted as Record<string, unknown>)[k] = ok
  }
  const session: Partial<Prefs> = {}
  const params = new URLSearchParams(search)
  for (const def of REGISTRY) {
    if (!('url' in def) || !params.has(def.url.param)) continue
    const v = coerce(def, params.get(def.url.param))
    if (v === undefined) continue
    if (def.url.persist) (persisted as Record<string, unknown>)[def.key] = v
    else (session as Record<string, unknown>)[def.key] = v
  }
  const listeners = new Set<Listener>()
  const view = (): Prefs => ({ ...persisted, ...session })
  const save = () => {
    const out: Record<string, unknown> = {}
    const d = defaults() as Record<string, unknown>
    for (const [k, v] of Object.entries(persisted)) if (JSON.stringify(v) !== JSON.stringify(d[k])) out[k] = v
    try {
      if (Object.keys(out).length) storage?.setItem(STORAGE_KEY, JSON.stringify(out))
      else storage?.removeItem(STORAGE_KEY)
    } catch {
      /* quota or privacy mode: prefs stay in memory for this visit */
    }
  }
  if (params.size) save()
  const emit = (changed: PrefKey[]) => {
    if (!changed.length) return
    const v = view()
    for (const fn of listeners) fn(v, changed)
  }
  const apply = (key: PrefKey, value: unknown): boolean => {
    const def = defOf(key)
    const v = def && coerce(def, value)
    if (v === undefined) return false
    delete (session as Record<string, unknown>)[key] // an explicit choice ends a URL override
    ;(persisted as Record<string, unknown>)[key] = v
    return true
  }
  return {
    get: (key) => view()[key],
    all: view,
    set(key, value) {
      const before = JSON.stringify(view()[key])
      if (!apply(key, value)) return false
      save()
      if (JSON.stringify(view()[key]) !== before) emit([key])
      return true
    },
    reset(key) {
      const d = defaults()
      const keys = key ? [key] : (Object.keys(d) as PrefKey[])
      for (const k of keys) {
        ;(persisted as Record<string, unknown>)[k] = d[k]
        delete (session as Record<string, unknown>)[k]
      }
      save()
      emit(keys)
    },
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    overridden: () => Object.keys(session) as PrefKey[],
    persisted: () => ({ ...persisted }),
    exportJson() {
      const out: Record<string, unknown> = { ...persisted }
      for (const def of JSON_REGISTRY) {
        let v: unknown
        try {
          v = coerceJson(def, JSON.parse(storage?.getItem(def.storageKey) ?? 'null'))
        } catch {
          v = undefined
        }
        if (v !== undefined) out[def.key] = v
      }
      return JSON.stringify({ kind: EXPORT_KIND, version: 1, prefs: out }, null, 2)
    },
    importJson(text) {
      const applied: PrefKey[] = []
      const appliedJson: string[] = []
      const rejected: string[] = []
      let obj: unknown
      try {
        obj = JSON.parse(text)
      } catch {
        return { applied, rejected: ['(not JSON)'] }
      }
      const prefs =
        (obj as { kind?: unknown; prefs?: unknown })?.kind === EXPORT_KIND
          ? (obj as { prefs: unknown }).prefs
          : null
      if (!prefs || typeof prefs !== 'object')
        return { applied, rejected: ['(not a nostr.watch preferences file)'] }
      for (const [k, v] of Object.entries(prefs)) {
        const jd = jsonDefOf(k)
        if (jd) {
          const ok = coerceJson(jd, v)
          let stored = false
          try {
            if (ok !== undefined && storage) storage.setItem(jd.storageKey, JSON.stringify(ok))
            stored = ok !== undefined && !!storage
          } catch {
            stored = false
          }
          if (stored) appliedJson.push(k)
          else rejected.push(k)
        } else if (defOf(k) && apply(k as PrefKey, v)) applied.push(k as PrefKey)
        else rejected.push(k)
      }
      save()
      emit(applied)
      return { applied: [...applied, ...appliedJson], rejected }
    },
  }
}

let shared: PrefsStore | null = null
/** The page-wide store (browser only). Survives ClientRouter navigations because modules are not re-evaluated. */
export function prefs(): PrefsStore {
  if (!shared) {
    let storage: KV | null = null
    try {
      storage = globalThis.localStorage ?? null
    } catch {
      storage = null
    }
    shared = createPrefsStore({ storage, search: globalThis.location?.search ?? '' })
  }
  return shared
}
/** test hook */
export const _resetShared = () => {
  shared = null
}
