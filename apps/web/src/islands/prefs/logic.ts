// Pure helpers behind the preferences UI and the status-bar source popover (one shared prefs store).
import { modeLabel, PROBE_MODES } from '../../local/modes.ts'

/** A row of the preferences panel (mockups js/prefs.js › REGISTRY), backed by a registry key or the home slot. */
export type RowKind =
  | 'seg'
  | 'skin'
  | 'toggle'
  | 'sources'
  | 'monitors'
  | 'napplet'
  | 'stepper'
  | 'speed'
  | 'delay'
  | 'probes'
  | 'every'
  | 'facts'
export type PanelRow = {
  key: string
  label: string
  desc: string
  kind: RowKind
  /** mockup `wide` (its inline grid-column 2 / 3): skin, type, page transition, source order */
  wide?: boolean
  /** [value, label] in the mockup's order; values the registry lacks are dropped */
  options?: readonly (readonly [string, string])[]
}
export type PanelGroup = { id: string; label: string; rows: PanelRow[] }

/** The home monitors panel choice lives in the napplet slot store (napplets/policy.ts › SLOT_KEY), not in prefs. */
export const NAPPLET_ROW = 'home.napplet'
/**
 * Registry keys with no row of their own (the mockup has none for them): `sources.enabled` is the switch on each
 * source row; `monitors.minActive` is the monitors page's floor for automatic selection;
 * `motion.speedMs` is the speed row's custom value; `local.lists` is chosen inside the local probes row;
 * `monitors.agreementOpen` is the monitor page's agreement panel, opened and closed there.
 */
export const NO_ROW = [
  'sources.enabled',
  'monitors.minActive',
  'motion.speedMs',
  'local.lists',
  'monitors.agreementOpen',
] as const

export const PANEL: readonly PanelGroup[] = [
  {
    id: 'appearance',
    label: 'appearance',
    rows: [
      {
        key: 'appearance.scheme',
        label: 'theme',
        desc: 'system follows your OS. dark is the brand default.',
        kind: 'seg',
        options: [
          ['system', 'system'],
          ['dark', 'dark'],
          ['light', 'light'],
        ],
      },
      {
        key: 'appearance.density',
        label: 'density',
        desc: 'auto: compact with a mouse, comfortable on touch.',
        kind: 'seg',
        options: [
          ['auto', 'auto'],
          ['compact', 'compact'],
          ['comfortable', 'comfortable'],
        ],
      },
      {
        key: 'appearance.scale',
        label: 'scale',
        desc: 'auto: enlarge everything to fill screens bigger than a laptop. off: browser zoom only.',
        kind: 'seg',
        options: [
          ['auto', 'auto'],
          ['off', 'off'],
        ],
      },
      {
        key: 'appearance.skin',
        label: 'skin',
        desc: 'how blocks look: colour, borders, corners, depth.',
        kind: 'skin',
        wide: true,
      },
      {
        key: 'appearance.font',
        label: 'type',
        desc: 'interface + numbers pairing.',
        kind: 'seg',
        wide: true,
        options: [
          ['geist', 'geist'],
          ['inter', 'inter'],
          ['plex', 'plex'],
          ['jetbrains', 'jetbrains'],
          ['commit', 'commit'],
          ['martian', 'martian'],
          ['fragment', 'fragment'],
        ],
      },
      {
        key: 'appearance.display',
        label: 'headings',
        desc: 'sans uses the interface face. the pixel faces are for those who want the brand everywhere; the wordmark is always pixel.',
        kind: 'seg',
        options: [
          ['sans', 'sans'],
          ['departure', 'departure'],
          ['geist-pixel', 'geist pixel'],
          ['silkscreen', 'silkscreen'],
        ],
      },
      {
        key: 'appearance.relayColors',
        label: 'relay colours',
        desc: 'each relay gets its own colour from its url (as on the old nostr.watch): name, marker, map dot, chart series.',
        kind: 'toggle',
      },
      {
        key: 'appearance.scanlines',
        label: 'scanlines',
        desc: 'faint CRT lines in dark mode. off in light mode regardless.',
        kind: 'toggle',
      },
      {
        key: 'appearance.numbers',
        label: 'numbers',
        desc: 'digit grouping',
        kind: 'seg',
        options: [
          ['en', '1,234'],
          ['space', '1 234'],
          ['dot', '1.234'],
        ],
      },
      {
        key: 'appearance.time',
        label: 'time',
        desc: 'how timestamps are shown',
        kind: 'seg',
        options: [
          ['relative', 'relative'],
          ['absolute', 'absolute'],
          ['utc', 'utc'],
        ],
      },
      {
        key: 'appearance.auditView',
        label: 'relay audit layout',
        desc: 'how a relay’s audit shows its results. board: one cell per test. conversation: what was asked beside the answer. cards: totals and one card per suite.',
        kind: 'seg',
        wide: true,
        options: [
          ['board', 'board'],
          ['conversation', 'conversation'],
          ['cards', 'cards'],
        ],
      },
    ],
  },
  {
    id: 'motion',
    label: 'motion',
    rows: [
      {
        key: 'motion.mode',
        label: 'animation',
        desc: 'full: cascades, tickers, transitions. reduced: short fades only. off: nothing moves. system follows prefers-reduced-motion.',
        kind: 'seg',
        options: [
          ['system', 'system'],
          ['full', 'full'],
          ['reduced', 'reduced'],
          ['off', 'off'],
        ],
      },
      {
        key: 'motion.flash',
        label: 'update flash',
        desc: 'a 1 s violet row flash when a relay reports, with the changed values flashing in sync (the old nostr.watch flash).',
        kind: 'seg',
        options: [
          ['row', 'row'],
          ['off', 'off'],
        ],
      },
      {
        key: 'motion.transitions',
        label: 'page transition',
        desc: 'how one page hands over to the next.',
        kind: 'seg',
        wide: true,
        options: [
          ['blocks', 'blocks'],
          ['cascade', 'cascade'],
          ['radiate', 'radiate'],
          ['scan', 'scan'],
          ['deal', 'deal'],
          ['none', 'none'],
        ],
      },
      {
        key: 'motion.speed',
        label: 'animation speed',
        desc: 'how fast page transitions and reveals play, fastest (0.5×) to slowest (2×). custom: how long one block takes to arrive, in ms (500 is normal). the update flash keeps its own 1 s.',
        kind: 'speed',
        wide: true,
        options: [
          ['fastest', 'fastest'],
          ['faster', 'faster'],
          ['normal', 'normal'],
          ['slower', 'slower'],
          ['slowest', 'slowest'],
          ['custom', 'custom'],
        ],
      },
      {
        key: 'motion.loader',
        label: 'loading graphic',
        desc: 'a faint full-screen pattern while the next page is late to arrive. off: nothing is drawn or downloaded.',
        kind: 'toggle',
      },
      {
        key: 'motion.loaderStyle',
        label: 'loading style',
        desc: 'fluid: a slow flow on the pixel grid. hairlines: fibre routed through relay nodes. minimal: the mark alone.',
        kind: 'seg',
        options: [
          ['fluid', 'fluid'],
          ['hairlines', 'hairlines'],
          ['minimal', 'minimal'],
        ],
      },
      {
        key: 'motion.loaderIntensity',
        label: 'loading contrast',
        desc: 'how strongly the pattern shows. all three stay muted: it is texture, not content.',
        kind: 'seg',
        options: [
          ['low', 'low'],
          ['medium', 'medium'],
          ['high', 'high'],
        ],
      },
      {
        key: 'motion.loaderDelay',
        label: 'loading delay',
        desc: 'how long a page may take before the pattern shows, so a quick page never flashes it.',
        kind: 'delay',
      },
      {
        key: 'table.live',
        label: 'live updates',
        desc: 'keep the page current after load. off = the static snapshot only.',
        kind: 'toggle',
      },
    ],
  },
  {
    id: 'data',
    label: 'data sources',
    rows: [
      {
        key: 'sources.order',
        label: 'source order',
        desc: 'each capability uses the first healthy source in this order. the build sets the defaults.',
        kind: 'sources',
        wide: true,
      },
      {
        key: 'local.mode',
        label: 'supplemental local probes',
        desc: 'local tests can back up live sources with your permission. opportunistic checks visited relays. passive scans gradually and exhaustive scans in parallel. lists checks only the relay lists you choose. relays see your IP address.',
        kind: 'probes',
        wide: true,
        options: PROBE_MODES.map((mode) => [mode, modeLabel(mode)] as const),
      },
      {
        key: 'local.every',
        label: 'local check frequency',
        desc: 'how long a local result counts before that relay is checked again. results are kept between visits for at least a day.',
        kind: 'every',
        wide: true,
      },
      {
        key: 'privacy.remoteImages',
        label: 'load profile pictures',
        desc: 'load public HTTPS avatars for your account and the people you follow.',
        kind: 'toggle',
      },
      {
        key: 'sources.failover',
        label: 'automatic failover',
        desc: 'try the next source if the first is unavailable. if all fail, local tests ask permission to connect directly. each relay can see your IP address.',
        kind: 'toggle',
      },
    ],
  },
  {
    id: 'nip66',
    label: 'nip-66',
    rows: [
      {
        key: 'monitors.selected',
        label: 'monitors',
        desc: 'auto uses the build’s default monitors and fills gaps gracefully. custom is chosen on the monitors page.',
        kind: 'monitors',
        options: [
          ['auto', 'auto'],
          ['custom', 'custom'],
        ],
      },
      {
        key: 'monitors.agreement',
        label: 'agreement',
        desc: 'which facts a monitor’s agreement score counts: each is how often its reports match the other monitors’ for the same relays. ip address and country are off by default: relays behind a cdn answer from a different place for each monitor.',
        kind: 'facts',
        wide: true,
      },
      {
        key: 'monitors.agreementWeigh',
        label: 'agreement score',
        desc: 'each fact equal: the mean of the facts’ shares. each relay equal: all matches over all comparisons, so facts compared on more relays weigh more. weakest fact: the lowest share.',
        kind: 'seg',
        options: [
          ['fact', 'each fact equal'],
          ['relay', 'each relay equal'],
          ['weakest', 'weakest fact'],
        ],
      },
      {
        key: 'monitors.agreementConsensus',
        label: 'agreement consensus',
        desc: 'what a monitor’s value must match: the other monitors’ most common value, or every other monitor’s.',
        kind: 'seg',
        options: [
          ['majority', 'most monitors'],
          ['all', 'every monitor'],
        ],
      },
      {
        key: 'monitors.agreementRtt',
        label: 'agreement rtt',
        desc: 'how near the other monitors’ median an open, read or write rtt must be to agree.',
        kind: 'seg',
        options: [
          ['10', '±10%'],
          ['25', '±25%'],
          ['50', '±50%'],
          ['75', '±75%'],
          ['100', '±100%'],
        ],
      },
      {
        key: 'nip66.freshness',
        label: 'freshness',
        desc: 'how late a monitor’s report may be, as a multiple of its stated frequency. nip-66 only: the api and cvm judge freshness themselves.',
        kind: 'stepper',
      },
    ],
  },
  {
    id: 'storage',
    label: 'storage',
    rows: [
      {
        key: 'storage.backend',
        label: 'cache',
        desc: 'opfs sqlite in a worker; falls back to indexeddb, then memory.',
        kind: 'seg',
        options: [
          ['auto', 'auto'],
          ['opfs', 'opfs'],
          ['idb', 'indexeddb'],
          ['memory', 'memory'],
        ],
      },
    ],
  },
  {
    id: 'a11y',
    label: 'accessibility',
    rows: [
      {
        key: 'a11y.shortcuts',
        label: 'single-key shortcuts',
        desc: '/ search · , preferences · t theme · g then r/m/o/s to go. ⌘K always works.',
        kind: 'toggle',
      },
      {
        key: 'a11y.announce',
        label: 'live announcements',
        desc: 'what screen readers hear when the live table changes',
        kind: 'seg',
        options: [
          ['off', 'off'],
          ['polite', 'summary'],
          ['all', 'every change'],
        ],
      },
    ],
  },
]

/** The panel's groups, `first` (a group id) moved to the front (mockups prefs.js › prefsPanel({ first })). */
export const panelGroups = (first = ''): PanelGroup[] =>
  [...PANEL].sort((a, b) => (a.id === first ? -1 : b.id === first ? 1 : 0))

/** The text a settings search matches (label and description, lower case). */
export const rowText = (r: PanelRow) => `${r.label} ${r.desc}`.toLowerCase()

/** Hide the `.pref` rows whose `data-text` doesn't contain the query (an empty query shows every row). */
export function filterRows(root: ParentNode, query: string): number {
  const q = query.trim().toLowerCase()
  let shown = 0
  root.querySelectorAll<HTMLElement>('.pref[data-text]').forEach((r) => {
    r.hidden = !!q && !(r.dataset.text ?? '').includes(q)
    if (!r.hidden) shown++
  })
  return shown
}

/** The source rows' names and lines (mockups prefs.js › sourcesCtl). */
export const SOURCE_ROW: Record<string, readonly [string, string]> = {
  rest: ['api', 'rest · api.nostr.watch/v2'],
  cvm: ['cvm', 'contextvm tools over nostr'],
  nip66: ['nip-66', 'raw monitor events from relays'],
}

/** True when a pref differs from its default (the changed dot and the row's reset). */
export const differs = (value: unknown, def: unknown) => JSON.stringify(value) !== JSON.stringify(def)

/** Move an item one step up (-1) or down (+1); out-of-range moves return a copy unchanged. */
export function moveItem<T>(list: readonly T[], index: number, dir: -1 | 1): T[] {
  const next = [...list]
  const to = index + dir
  if (index < 0 || index >= next.length || to < 0 || to >= next.length) return next
  ;[next[index], next[to]] = [next[to], next[index]]
  return next
}

/** Toggle membership, keeping the canonical option order. Never empties a list marked `required`. */
export function toggleItem(
  list: readonly string[],
  value: string,
  options: readonly string[],
  required = false,
): string[] {
  const has = list.includes(value)
  if (has && required && list.length === 1) return [...list]
  const set = new Set(has ? list.filter((v) => v !== value) : [...list, value])
  return options.filter((o) => set.has(o))
}

export const SOURCE_LABEL: Record<string, string> = { nip66: 'NIP-66', rest: 'API', cvm: 'CVM' }
export const sourceLabel = (s: string) => SOURCE_LABEL[s] ?? s

/** Human label for an enum option value ('refined-graphite' → 'refined graphite'). */
export const optionLabel = (v: string) => v.replace(/-/g, ' ')

/** File name for an exported preferences file, dated (UTC). */
export const exportFileName = (now = new Date()) =>
  `nostr-watch-preferences-${now.toISOString().slice(0, 10)}.json`

export type ImportResult = { applied: string[]; rejected: string[] }
export function importSummary(r: ImportResult): string {
  if (!r.applied.length && !r.rejected.length) return 'nothing to import'
  const a = r.applied.length ? `applied ${r.applied.length}` : 'applied none'
  return r.rejected.length ? `${a}; ignored ${r.rejected.length} (${r.rejected.slice(0, 3).join(', ')})` : a
}

/** One step up or down within the bounds, on the step grid (no float drift: 1.1 + 0.05 is 1.15). */
export function stepValue(v: number, dir: -1 | 1, min: number, max: number, step: number): number {
  const next = Math.round((v + dir * step) / step) * step
  return Math.round(Math.min(max, Math.max(min, next)) * 100) / 100
}

/** Why the freshness setting may not be in effect: NIP-66 disabled, or another source ahead of it. */
export function freshnessNote(enabled: readonly string[], order: readonly string[]): string | null {
  if (!enabled.includes('nip66')) return 'inactive: nip-66 is switched off, so nothing is judged by it'
  const first = order.find((s) => enabled.includes(s))
  if (first && first !== 'nip66')
    return `applies only while nip-66 serves the data; ${first === 'rest' ? 'the api' : first} is ahead of it`
  return null
}
