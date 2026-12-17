// Preference registry (architecture preferences.md, ux preferences page). One definition per key drives the
// store, validation, the URL overrides, the head script and (later) the generated preferences UI.
import { DEFAULT_SKIN, FONTS, SKINS } from '../styles/skins'
import { sanitizePresetsDoc } from '../table/presets-doc.ts'
import { PRESETS_KEY } from '../table/presets.ts'

export const SOURCES = ['nip66', 'rest', 'cvm'] as const
export type SourceId = (typeof SOURCES)[number]

type Base<T> = {
  key: string
  group: 'appearance' | 'motion' | 'sources' | 'monitors' | 'storage' | 'table' | 'privacy'
  label: string
  default: T
  /** query-string name that overrides this pref (?skin=…); `persist` keeps the override after the visit */
  url?: { param: string; persist: boolean }
  /** applied to <html data-*> by the head script before first paint */
  attr?: string
}
export type EnumDef = Base<string> & { type: 'enum'; options: readonly string[] }
export type BoolDef = Base<boolean> & { type: 'bool' }
export type NumberDef = Base<number> & { type: 'number'; min: number; max: number }
export type ListDef = Base<string[]> & { type: 'list'; options?: readonly string[]; ordered?: boolean }
export type PrefDef = EnumDef | BoolDef | NumberDef | ListDef

export const REGISTRY = [
  {
    key: 'appearance.skin',
    group: 'appearance',
    label: 'Skin',
    type: 'enum',
    options: SKINS,
    default: DEFAULT_SKIN,
    url: { param: 'skin', persist: true },
    attr: 'skin',
  },
  {
    key: 'appearance.scheme',
    group: 'appearance',
    label: 'Theme',
    type: 'enum',
    options: ['system', 'dark', 'light'],
    default: 'system',
    url: { param: 'scheme', persist: false },
    attr: 'scheme',
  },
  {
    key: 'appearance.font',
    group: 'appearance',
    label: 'Font',
    type: 'enum',
    options: FONTS,
    default: 'geist',
    url: { param: 'font', persist: true },
    attr: 'font',
  },
  {
    key: 'appearance.density',
    group: 'appearance',
    label: 'Density',
    type: 'enum',
    options: ['auto', 'compact', 'comfortable'],
    default: 'auto', // mockups core.js: auto = compact with a mouse, comfortable on touch (tokens.css › pointer: coarse)
    url: { param: 'density', persist: false },
    attr: 'density',
  },
  {
    key: 'motion.mode',
    group: 'motion',
    label: 'Animation',
    type: 'enum',
    options: ['system', 'full', 'reduced', 'off'],
    default: 'system',
    url: { param: 'motion', persist: false },
    attr: 'motion',
  },
  {
    key: 'motion.flash',
    group: 'motion',
    label: 'Update flash',
    type: 'enum',
    options: ['row', 'off'],
    default: 'row',
  },
  {
    key: 'motion.transitions',
    group: 'motion',
    label: 'Page transitions',
    type: 'enum',
    options: ['cascade', 'none'],
    default: 'cascade',
    url: { param: 'vt', persist: false },
  },
  {
    key: 'sources.enabled',
    group: 'sources',
    label: 'Data sources',
    type: 'list',
    options: SOURCES,
    default: [...SOURCES],
  },
  {
    key: 'sources.order',
    group: 'sources',
    label: 'Source priority',
    type: 'list',
    options: SOURCES,
    ordered: true,
    default: ['nip66', 'rest', 'cvm'],
  },
  { key: 'sources.failover', group: 'sources', label: 'Automatic failover', type: 'bool', default: true },
  { key: 'monitors.selected', group: 'monitors', label: 'Monitors', type: 'list', default: [] },
  {
    key: 'monitors.minActive',
    group: 'monitors',
    label: 'Minimum active monitors',
    type: 'number',
    min: 1,
    max: 20,
    default: 3,
  },
  {
    key: 'storage.backend',
    group: 'storage',
    label: 'Local storage',
    type: 'enum',
    options: ['auto', 'opfs', 'idb', 'memory'],
    default: 'auto',
  },
  { key: 'table.live', group: 'table', label: 'Live updates', type: 'bool', default: true },
  {
    key: 'privacy.remoteImages',
    group: 'privacy',
    label: 'Load relay icons and banners',
    type: 'bool',
    default: true,
  },
] as const satisfies readonly PrefDef[]

export type PrefKey = (typeof REGISTRY)[number]['key']
export type Prefs = Record<PrefKey, string | boolean | number | string[]>

export const defOf = (key: string): PrefDef | undefined =>
  (REGISTRY as readonly PrefDef[]).find((d) => d.key === key)

export function defaults(): Prefs {
  return Object.fromEntries(
    REGISTRY.map((d) => [d.key, Array.isArray(d.default) ? [...d.default] : d.default]),
  ) as Prefs
}

/** Coerce an untrusted value (storage, URL, import file) to a valid value for `def`, or undefined. */
export function coerce(def: PrefDef, raw: unknown): Prefs[PrefKey] | undefined {
  switch (def.type) {
    case 'enum':
      return typeof raw === 'string' && def.options.includes(raw) ? raw : undefined
    case 'bool':
      if (typeof raw === 'boolean') return raw
      return raw === 'true' || raw === '1' ? true : raw === 'false' || raw === '0' ? false : undefined
    case 'number': {
      const n =
        typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN
      return Number.isFinite(n) ? Math.min(def.max, Math.max(def.min, n)) : undefined
    }
    case 'list': {
      const arr = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : null
      if (!arr) return undefined
      const out: string[] = []
      for (const v of arr) {
        if (typeof v !== 'string') continue
        const s = v.trim()
        if (!s || out.includes(s) || s.length > 128) continue
        if (def.options && !def.options.includes(s)) continue
        out.push(s)
      }
      // an ordered list over a fixed option set always lists every option (missing ones keep default order)
      if (def.ordered && def.options) for (const o of def.default) if (!out.includes(o)) out.push(o)
      return out
    }
  }
}

/**
 * JSON-valued entries: documents kept under their own storage key (not in `nw.prefs.v1`) that still travel
 * in the preferences export/import. Every import goes through `validate`; the preferences UI skips these.
 */
export type JsonDef = {
  key: string
  group: Base<unknown>['group']
  label: string
  type: 'json'
  storageKey: string
  validate: (raw: unknown) => unknown
}
export const JSON_REGISTRY: readonly JsonDef[] = [
  {
    key: 'table.presets',
    group: 'table',
    label: 'Table filter and column presets',
    type: 'json',
    storageKey: PRESETS_KEY,
    validate: sanitizePresetsDoc,
  },
]
export const jsonDefOf = (key: string): JsonDef | undefined => JSON_REGISTRY.find((d) => d.key === key)
/** Validate an untrusted JSON entry value; undefined when unusable. */
export const coerceJson = (def: JsonDef, raw: unknown): unknown => def.validate(raw) ?? undefined
