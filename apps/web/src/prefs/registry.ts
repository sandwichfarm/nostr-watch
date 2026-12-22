// Preference registry (architecture preferences.md, ux preferences page). One definition per key drives the
// store, validation, the URL overrides, the head script and (later) the generated preferences UI.
import { DEFAULT_SKIN, DISPLAYS, FONTS, SKINS } from '../styles/skins'
import { sanitizePresetsDoc } from '../table/presets-doc.ts'
import { PRESETS_KEY } from '../table/presets.ts'
import { MULTIPLIER } from '../domain/freshness.ts'
import {
  CONSENSUS,
  DEFAULT_FACTS,
  DEFAULT_SETTINGS,
  FACT_KEYS,
  RTT_TOLERANCES,
  WEIGHS,
} from '../domain/agreement.ts'
import { EVERY } from '../local/every.ts'
import { PROBE_MODES } from '../local/modes.ts'
import { SPEED_KEYS, SPEED_MS } from '../motion/speed.ts'
import { AUDIT_VIEWS } from './audit-views.ts'
import { LOADER_DELAY, LOADER_INTENSITIES, LOADER_STYLES } from '../motion/loader/config.ts'

export const SOURCES = ['rest', 'cvm', 'nip66'] as const
export type SourceId = (typeof SOURCES)[number]

type Base<T> = {
  key: string
  group: 'appearance' | 'motion' | 'sources' | 'monitors' | 'storage' | 'table' | 'privacy' | 'a11y'
  label: string
  default: T
  /** query-string name that overrides this pref (?skin=…); `persist` keeps the override after the visit */
  url?: { param: string; persist: boolean }
  /** applied to <html data-*> by the head script before first paint (an enum's value; a bool's presence) */
  attr?: string
}
export type EnumDef = Base<string> & { type: 'enum'; options: readonly string[] }
export type BoolDef = Base<boolean> & { type: 'bool' }
export type NumberDef = Base<number> & { type: 'number'; min: number; max: number; step?: number }
export type ListDef = Base<string[]> & {
  type: 'list'
  options?: readonly string[]
  ordered?: boolean
  maxLength?: number
}
export type PrefDef = EnumDef | BoolDef | NumberDef | ListDef

/**
 * The build's freshness multiplier (config nip66.freshnessMultiplier, published as <html data-freshness>) is the
 * preference's default in the browser; elsewhere (build, tests) the domain default.
 */
export function buildFreshness(root: { dataset: DOMStringMap } | null | undefined): number {
  const n = Number(root?.dataset.freshness)
  return Number.isFinite(n) && n >= MULTIPLIER.min && n <= MULTIPLIER.max ? n : MULTIPLIER.default
}

/**
 * The build's source order (config sources.defaultOrder, published as <html data-source-order>) is the preference's
 * default in the browser; it always lists every source, the ones the build left out last.
 */
export function buildOrder(root: { dataset: DOMStringMap } | null | undefined): SourceId[] {
  const named = (root?.dataset.sourceOrder ?? '').split(',')
  const order = [...new Set(named)].filter((s): s is SourceId => (SOURCES as readonly string[]).includes(s))
  return [...order, ...SOURCES.filter((s) => !order.includes(s))]
}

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
    key: 'appearance.display',
    group: 'appearance',
    label: 'Headings',
    type: 'enum',
    options: DISPLAYS,
    default: 'sans',
    url: { param: 'display', persist: true },
    attr: 'display',
  },
  // each relay's own hue (mockups core.js › relayColor) on names, markers, map dots and chart series
  {
    key: 'appearance.relayColors',
    group: 'appearance',
    label: 'Relay colours',
    type: 'bool',
    default: true,
    attr: 'relay-colors',
  },
  // faint CRT lines in dark mode (base.css › :root[data-scan] body::after; light mode sets --scan-opacity: 0)
  {
    key: 'appearance.scanlines',
    group: 'appearance',
    label: 'Scanlines',
    type: 'bool',
    default: true,
    attr: 'scan',
  },
  {
    key: 'appearance.numbers',
    group: 'appearance',
    label: 'Numbers',
    type: 'enum',
    options: ['en', 'space', 'dot'],
    default: 'en',
    attr: 'numbers',
  },
  {
    key: 'appearance.time',
    group: 'appearance',
    label: 'Time',
    type: 'enum',
    options: ['relative', 'absolute', 'utc'],
    default: 'relative',
    attr: 'time',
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
    key: 'appearance.scale',
    group: 'appearance',
    label: 'Scale',
    type: 'enum',
    options: ['auto', 'off'],
    default: 'auto', // auto = enlarge the whole page on viewports larger than a laptop's (prefs/scale.ts)
    url: { param: 'scale', persist: false },
    attr: 'scale',
  },
  {
    // how the relay audit lays out its results; the switch on the audit page writes it too
    key: 'appearance.auditView',
    group: 'appearance',
    label: 'Relay audit layout',
    type: 'enum',
    options: AUDIT_VIEWS,
    default: 'board',
    attr: 'audit-view',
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
    options: ['blocks', 'cascade', 'radiate', 'scan', 'deal', 'none'],
    default: 'blocks',
    url: { param: 'vt', persist: false },
  },
  // the duration multiplier of every transition and reveal timeline (motion/speed.ts); not the update flash
  {
    key: 'motion.speed',
    group: 'motion',
    label: 'Animation speed',
    type: 'enum',
    options: SPEED_KEYS,
    default: 'fastest',
    url: { param: 'speed', persist: false },
  },
  {
    // the custom speed: one block's arrival in ms (500 = 1×); used while motion.speed is 'custom'
    key: 'motion.speedMs',
    group: 'motion',
    label: 'Custom speed (ms)',
    type: 'number',
    min: SPEED_MS.min,
    max: SPEED_MS.max,
    step: 1,
    default: SPEED_MS.default,
    url: { param: 'speedms', persist: false },
  },
  // the loading graphic between pages (motion/loader): shown only when the next page is late
  { key: 'motion.loader', group: 'motion', label: 'Loading graphic', type: 'bool', default: true },
  {
    key: 'motion.loaderStyle',
    group: 'motion',
    label: 'Loading graphic style',
    type: 'enum',
    options: LOADER_STYLES,
    default: 'fluid',
  },
  {
    key: 'motion.loaderIntensity',
    group: 'motion',
    label: 'Loading graphic intensity',
    type: 'enum',
    options: LOADER_INTENSITIES,
    default: 'medium',
  },
  {
    key: 'motion.loaderDelay',
    group: 'motion',
    label: 'Loading graphic delay (ms)',
    type: 'number',
    min: LOADER_DELAY.min,
    max: LOADER_DELAY.max,
    step: LOADER_DELAY.step,
    default: LOADER_DELAY.default,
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
    default: buildOrder(globalThis.document?.documentElement),
  },
  { key: 'sources.failover', group: 'sources', label: 'Automatic failover', type: 'bool', default: true },
  {
    key: 'local.mode',
    group: 'monitors',
    label: 'Supplemental local probes',
    type: 'enum',
    options: PROBE_MODES,
    default: 'fallback',
  },
  {
    // minutes before a relay is checked again (local/every.ts)
    key: 'local.every',
    group: 'monitors',
    label: 'Local check frequency',
    type: 'number',
    min: EVERY.min,
    max: EVERY.max,
    step: 1,
    default: EVERY.default,
  },
  {
    // the relay lists checked while local.mode is 'lists' (personal/lists.ts › listKey). Identifiers can be long.
    key: 'local.lists',
    group: 'monitors',
    label: 'Relay lists to check',
    type: 'list',
    maxLength: 512,
    default: [],
  },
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
    // the facts a monitor's agreement score counts (domain/agreement.ts › FACTS); an empty list counts none (—)
    key: 'monitors.agreement',
    group: 'monitors',
    label: 'Agreement counts',
    type: 'list',
    options: FACT_KEYS,
    default: DEFAULT_FACTS,
  },
  // how the agreement score is calculated (domain/agreement.ts › ScoreSettings)
  {
    key: 'monitors.agreementWeigh',
    group: 'monitors',
    label: 'Agreement score',
    type: 'enum',
    options: WEIGHS,
    default: DEFAULT_SETTINGS.weigh,
  },
  {
    key: 'monitors.agreementConsensus',
    group: 'monitors',
    label: 'Agreement consensus',
    type: 'enum',
    options: CONSENSUS,
    default: DEFAULT_SETTINGS.consensus,
  },
  {
    key: 'monitors.agreementRtt',
    group: 'monitors',
    label: 'Agreement RTT tolerance',
    type: 'enum',
    options: RTT_TOLERANCES,
    default: DEFAULT_SETTINGS.tolerance,
  },
  // the monitor page's agreement panel, open or closed (on <html data-agree-open> before first paint)
  {
    key: 'monitors.agreementOpen',
    group: 'monitors',
    label: 'Agreement details open',
    type: 'bool',
    default: false,
    attr: 'agree-open',
  },
  {
    // NIP-66 only (domain/freshness.ts): the API and CVM judge freshness server-side and are never re-filtered.
    key: 'nip66.freshness',
    group: 'monitors',
    label: 'Freshness multiplier',
    type: 'number',
    min: MULTIPLIER.min,
    max: MULTIPLIER.max,
    step: MULTIPLIER.step,
    default: buildFreshness(globalThis.document?.documentElement),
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
    label: 'Load profile pictures',
    type: 'bool',
    default: true,
  },
  { key: 'a11y.shortcuts', group: 'a11y', label: 'Single-key shortcuts', type: 'bool', default: true },
  {
    key: 'a11y.announce',
    group: 'a11y',
    label: 'Live announcements',
    type: 'enum',
    options: ['off', 'polite', 'all'],
    default: 'polite',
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
      if (!Number.isFinite(n)) return undefined
      const c = Math.min(def.max, Math.max(def.min, n))
      return def.step ? Math.round(Math.round(c / def.step) * def.step * 1e6) / 1e6 : c
    }
    case 'list': {
      const arr = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : null
      if (!arr) return undefined
      const out: string[] = []
      for (const v of arr) {
        if (typeof v !== 'string') continue
        const s = v.trim()
        if (!s || out.includes(s) || s.length > (def.maxLength ?? 128)) continue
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
