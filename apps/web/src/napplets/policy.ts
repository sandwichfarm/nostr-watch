// Pure policy for the napplet slot host: which napplets, which domains, which theme, which intents.
// No DOM and no Kehto imports here, so every rule is unit-tested.
import { npubEncode } from 'applesauce-core/helpers/pointers'
import { relayPath } from '../domain/relay-path.ts'

/** The napplets this host serves. monitor-map is deprecated (PR #1024): monitor-globe draws both views. */
export const NAPPLETS = ['monitor-globe'] as const
export type NappletName = (typeof NAPPLETS)[number]
export type Scheme = 'dark' | 'light'

/** A slot's view: monitor-globe's `projection` setting (NAP-CONFIG). `flat` is the old monitor-map. */
export const PROJECTIONS = ['flat', 'globe'] as const
export type Projection = (typeof PROJECTIONS)[number]
export const isProjection = (v: unknown): v is Projection =>
  typeof v === 'string' && (PROJECTIONS as readonly string[]).includes(v)
/** A slot's view from a projection, or a legacy napplet name (remembered choices, `data-initial`); else null. */
export function projectionOf(v: unknown): Projection | null {
  if (isProjection(v)) return v
  if (v === 'monitor-map') return 'flat'
  if (v === 'monitor-globe') return 'globe'
  return null
}

export interface Manifest {
  kind: number
  tags: string[][]
  content?: string
}

export const isNapplet = (v: unknown): v is NappletName =>
  typeof v === 'string' && (NAPPLETS as readonly string[]).includes(v)

/** Domains a manifest declares, by tag: R = required, O = optional. */
export const domainsOf = (m: Manifest, tag: 'R' | 'O'): string[] =>
  m.tags.filter((t) => t[0] === tag && typeof t[1] === 'string').map((t) => t[1])

/** Domains this read-only shell gives: everything declared except `resource` (no remote bytes). */
export function grantedDomains(m: Manifest): string[] {
  return [...new Set([...domainsOf(m, 'R'), ...domainsOf(m, 'O')])].filter((d) => d !== 'resource')
}

/**
 * The domain list baked into a napplet's srcdoc prelude: `shell` plus every granted domain, sorted.
 * The srcdoc is prepared at build time (so the shell CSP can hash its inline scripts), and the host
 * refuses to load it if the live Kehto environment resolves a different set.
 */
export const srcdocDomains = (m: Manifest): string[] => [...new Set(['shell', ...grantedDomains(m)])].sort()

/** True when two domain lists hold the same set. */
export const sameDomains = (a: readonly string[], b: readonly string[]): boolean => {
  const x = [...new Set(a)].sort()
  const y = [...new Set(b)].sort()
  return x.length === y.length && x.every((d, i) => d === y[i])
}

/** Required domains the shell can't give: a napplet with any of these is refused. */
export const missingDomains = (m: Manifest, granted: readonly string[]): string[] =>
  domainsOf(m, 'R').filter((d) => d !== 'shell' && !granted.includes(d))

const HEX6 = /^#[0-9a-f]{6}$/i
const BRAND: Record<Scheme, { background: string; text: string; primary: string }> = {
  dark: { background: '#0b0d0e', text: '#d9dee0', primary: '#39ff88' },
  light: { background: '#f4f5f4', text: '#15191b', primary: '#0a8a45' },
}

export interface ThemeInput {
  scheme?: unknown
  /** the page's monitor colour (--live): monitor-globe's `marker` on the bare looks */
  live?: unknown
  bg?: unknown
  fg?: unknown
  primary?: unknown
  skin?: unknown
  /** preferences › relay colours: false draws every relay in the accent (monitor-globe's `tint`) */
  tint?: unknown
}

/** NAP-THEME payload. Only #rrggbb colours pass; anything else falls back to the brand theme. */
export function themeFor(t: ThemeInput) {
  const scheme: Scheme = t.scheme === 'light' ? 'light' : 'dark'
  const hex = (x: unknown) => (typeof x === 'string' && HEX6.test(x) ? x.toLowerCase() : undefined)
  const skin = typeof t.skin === 'string' && /^[a-z-]{3,24}$/.test(t.skin) ? t.skin : ''
  const base = BRAND[scheme]
  return {
    scheme,
    title: `nostr.watch ${skin ? `${skin} ` : ''}${scheme}`,
    colors: {
      background: hex(t.bg) ?? base.background,
      text: hex(t.fg) ?? base.text,
      primary: hex(t.primary) ?? base.primary,
    },
  }
}

/** Convert any CSS colour string the browser computed (rgb()/rgba()/#hex) to #rrggbb, or undefined. */
export function toHex(css: string | null | undefined): string | undefined {
  if (!css) return undefined
  const s = css.trim()
  if (HEX6.test(s)) return s.toLowerCase()
  const m = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/i.exec(s)
  if (!m) return undefined
  const n = m.slice(1, 4).map(Number)
  if (n.some((x) => x > 255)) return undefined
  return `#${n.map((x) => x.toString(16).padStart(2, '0')).join('')}`
}

/** A css colour composited over an opaque page colour, as #rrggbb; undefined when either can't be read. */
export function overPage(
  css: string | null | undefined,
  page: string | null | undefined,
): string | undefined {
  const m = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})(?:[\s,/]+([\d.]+)(%?))?\s*\)$/i.exec(
    (css ?? '').trim(),
  )
  const under = toHex(page)
  if (!m || !under) return toHex(css)
  const a = m[4] == null ? 1 : Math.min(1, Math.max(0, Number(m[4]) / (m[5] ? 100 : 1)))
  const base = [1, 3, 5].map((i) => parseInt(under.slice(i, i + 2), 16))
  const c = [m[1], m[2], m[3]].map(Number)
  if (c.some((x) => x > 255) || !Number.isFinite(a)) return undefined
  return `#${c
    .map((x, i) =>
      Math.round(x * a + base[i]! * (1 - a))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`
}

/** NAP-INTENT's `IntentRequest`, as the napplet's binding normalises it from `napplet:<archetype>/open?…`. */
export interface IntentRequest {
  archetype?: unknown
  action?: unknown
  convention?: unknown
  /** the URI's query parameters */
  payload?: unknown
}

/**
 * Map a napplet intent to one of our own pages: `napplet:relay/open?url=wss://…` and `napplet:monitor/open?pubkey=<hex>`.
 * Only those are answered, and only with same-origin absolute paths built from validated values; everything else
 * returns null (refused). The request's `handlerHint` names the napplet suggested to handle it, never the relay.
 */
export function intentToPath(req: IntentRequest): string | null {
  if (req.action !== 'open' || req.convention !== `napplet:${req.archetype}/open`) return null
  const payload = (req.payload && typeof req.payload === 'object' ? req.payload : {}) as Record<
    string,
    unknown
  >
  if (req.archetype === 'relay') return relayPath(payload.url)
  if (
    req.archetype === 'monitor' &&
    typeof payload.pubkey === 'string' &&
    /^[0-9a-f]{64}$/.test(payload.pubkey)
  )
    return `/monitors/${npubEncode(payload.pubkey)}/`
  return null
}

/** True only for same-origin absolute paths into our own sections (defence in depth for navigation). */
export const isOwnPath = (p: unknown): p is string =>
  typeof p === 'string' && /^\/(relays|monitors)\/[A-Za-z0-9._~%\-/:]+\/$/.test(p) && !p.includes('//')

/**
 * A slot's look. `panel` is the relays page's map (mockups js/charts.js › map): monitor-globe (flat) draws
 * every placed relay in its own colour plus the monitors, on the whole world, with no toolbar,
 * legend or scanlines (the page draws the mockup's legend and caption around it).
 */
export type Look = 'default' | 'panel' | 'relay' | 'monitors' | 'reach'
const LOOKS: readonly string[] = ['default', 'panel', 'relay', 'monitors', 'reach']
export const isLook = (v: unknown): v is Look => typeof v === 'string' && LOOKS.includes(v)

/** A relay a `relay` look focuses: a ws(s) url that has a canonical page of ours, else null. */
export const focusRelay = (v: unknown): string | null =>
  typeof v === 'string' && v.length <= 512 && /^wss?:\/\//i.test(v) && relayPath(v) ? v : null

/**
 * The monitors a `relay` look plots: the ones the page's snapshot says reported the relay, as hex pubkeys
 * (comma-separated, deduped, at most 64). Anything else is dropped.
 */
export function focusMonitors(v: unknown): string[] {
  if (typeof v !== 'string' || v.length > 64 * 65) return []
  return [...new Set(v.split(',').map((x) => x.trim().toLowerCase()))]
    .filter((x) => /^[0-9a-f]{64}$/.test(x))
    .slice(0, 64)
}

const PLACE = /^(-?\d{1,2}(?:\.\d{1,6})?),(-?\d{1,3}(?:\.\d{1,6})?),([osxm]),(\S{1,512})$/

/**
 * The places a `reach` look plots, from the page's snapshot (monitor-globe's `places` setting): space-separated
 * `lat,lon,o|s|x,wss://relay` and `lat,lon,m,<hex>` (a monitor). Malformed entries are dropped; at most 2000.
 */
export function focusPlaces(v: unknown): string {
  if (typeof v !== 'string' || v.length > 400_000) return ''
  return v
    .split(/\s+/)
    .filter((e) => {
      const m = PLACE.exec(e)
      if (!m || Math.abs(Number(m[1])) > 90 || Math.abs(Number(m[2])) > 180) return false
      return m[3] === 'm' ? /^[0-9a-f]{64}$/.test(m[4]!) : /^wss?:\/\/\S+$/i.test(m[4]!)
    })
    .slice(0, 2000)
    .join(' ')
}

/** One `places` entry for a relay or monitor the snapshot locates ([lat, lon]), else null. */
export function placeOf(
  geo: readonly [number, number] | null | undefined,
  id: string,
  state: 'online' | 'stale' | 'offline' | 'monitor',
): string | null {
  if (!geo) return null
  const k = { online: 'o', stale: 's', offline: 'x', monitor: 'm' }[state]
  const e = `${+geo[0].toFixed(3)},${+geo[1].toFixed(3)},${k},${id}`
  return focusPlaces(e) ? e : null
}

/**
 * The NAP-CONFIG values this read-only shell holds for a napplet in a slot of this look. The shell
 * is the only writer (NAP-CONFIG, napplet/naps PR #14 @ bed9cb5); values the napplet's schema does
 * not declare are dropped by the config service, so an empty object means "the napplet's defaults".
 * `relay` is the relay page's geo map: one relay and the monitors that reported it, fitted to them.
 * `monitors` is the monitors page's map view: every located monitor (the page's, when it lists them), no relays.
 * `reach` is the monitor page's coverage map: the relays these monitors reported and the monitors, fitted; with
 * places and no monitors it is the operator page's location map: those relays only, fitted.
 */
export function configFor(
  projection: Projection,
  look: Look,
  relay: string | null = null,
  monitors: readonly string[] = [],
  live: unknown = null,
  places: unknown = '',
  tint: unknown = null,
  settings: unknown = {},
): Record<string, unknown> {
  const page = pageSettings(settings)
  const base = configLook(look, relay, monitors, focusPlaces(places))
  // the bare looks draw monitors in the page's own monitor colour (mockups components.css › .map .mon)
  const out: Record<string, unknown> =
    Object.keys(base).length && typeof live === 'string' && HEX6.test(live)
      ? { ...base, marker: live.toLowerCase() }
      : { ...base }
  for (const [k, v] of Object.entries(page)) if (!(k in out) && k !== 'tint') out[k] = v
  out.projection = isProjection(projection) ? projection : 'flat'
  // the visitor turned per-relay colours off (preferences › relay colours, ?rc=0): every relay in the accent
  return tint === '0' || tint === false ? { ...out, tint: false } : out
}

function configLook(
  look: Look,
  relay: string | null,
  monitors: readonly string[],
  places: string,
): Record<string, unknown> {
  // the relays and monitors map views keep the napplet's toolbar: its own flat/globe selector is the only one
  if (look === 'panel') return { layer: 'relays', legend: false, texture: false }
  if (look === 'relay' && focusRelay(relay))
    return {
      layer: 'relay',
      relay,
      monitors: focusMonitors(monitors.join(',')).join(','),
      toolbar: false,
      legend: false,
      texture: false,
    }
  if (look === 'monitors')
    return {
      layer: 'monitors',
      monitors: focusMonitors(monitors.join(',')).join(','),
      legend: false,
      texture: false,
    }
  const reach = focusMonitors(monitors.join(','))
  // some monitors' reach, or (the operator page) just the host's places with no monitor
  if (look === 'reach' && (reach.length || places))
    return {
      layer: 'reach',
      ...(reach.length ? { monitors: reach.join(',') } : {}),
      ...(places ? { places } : {}),
      toolbar: false,
      legend: false,
      texture: false,
    }
  return {}
}

/**
 * A page's own context for a slot (a table filter, a selection): extra NAP-CONFIG keys, passed through as given.
 * Only plain keys and primitive values pass, within a size budget; the slot's look and projection always win.
 * A napplet whose schema doesn't declare a key never sees it (the config service drops it), so a page can send
 * keys a newer monitor-globe reads and an older one ignores.
 */
export type PageSettings = Record<string, string | number | boolean>
const SETTING_KEY = /^[a-z][a-z0-9-]{0,39}$/i
export function pageSettings(input: unknown): PageSettings {
  const out: PageSettings = {}
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out
  let budget = 64_000
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (!SETTING_KEY.test(k) || Object.keys(out).length >= 32) continue
    if (typeof v === 'number' && !Number.isFinite(v)) continue
    if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean') continue
    budget -= k.length + String(v).length
    if (budget < 0) break
    out[k] = v
  }
  return out
}

/** URL of the shell document for a slot; colours are re-validated by the shell itself. */
export function shellSrc(
  projection: Projection,
  t: ThemeInput = {},
  look: Look = 'default',
  relay: string | null = null,
  monitors: readonly string[] = [],
  places = '',
  settings: PageSettings = {},
): string {
  const th = themeFor(t)
  const q = new URLSearchParams({
    napplet: 'monitor-globe',
    projection: isProjection(projection) ? projection : 'flat',
    scheme: th.scheme,
  })
  if (look !== 'default') q.set('look', look)
  const focus = look === 'relay' ? focusRelay(relay) : null
  if (focus) q.set('relay', focus)
  const mons = focus || look === 'monitors' || look === 'reach' ? focusMonitors(monitors.join(',')) : []
  if (mons.length) q.set('monitors', mons.join(','))
  const where = look === 'reach' ? focusPlaces(places) : ''
  if (HEX6.test(String(t.bg))) q.set('bg', th.colors.background)
  if (HEX6.test(String(t.fg))) q.set('fg', th.colors.text)
  if (HEX6.test(String(t.primary))) q.set('primary', th.colors.primary)
  if (look !== 'default' && HEX6.test(String(t.live))) q.set('live', String(t.live).toLowerCase())
  if (t.tint === false) q.set('rc', '0')
  const extra = pageSettings(settings)
  if (Object.keys(extra).length) q.set('cfg', JSON.stringify(extra))
  // the places go in the fragment, which never reaches the server: a live relays map is ~90 kB of them, and servers
  // refuse a request line that long (HTTP 431 or 414)
  return `/napplets/shell/?${q}${where ? `#${new URLSearchParams({ places: where })}` : ''}`
}

/** The places in a shell URL's fragment (`location.hash`), as `shellSrc` put them there; else null. */
export const placesIn = (hash: string): string | null =>
  new URLSearchParams(hash.replace(/^#/, '')).get('places')

export const SLOT_KEY = 'nw.slot.v1'

/** Remembered view per slot id (a legacy napplet name reads as its view); unknown values fall back. */
export function readSlot(
  storage: Pick<Storage, 'getItem'> | null,
  id: string,
  fallback: Projection,
): Projection {
  try {
    const all = JSON.parse(storage?.getItem(SLOT_KEY) ?? '{}') as Record<string, unknown>
    return projectionOf(all?.[id]) ?? fallback
  } catch {
    return fallback
  }
}

export function writeSlot(
  storage: Pick<Storage, 'getItem' | 'setItem'> | null,
  id: string,
  name: Projection,
): void {
  if (!storage || !isProjection(name)) return
  let all: Record<string, unknown> = {}
  try {
    const parsed = JSON.parse(storage.getItem(SLOT_KEY) ?? '{}')
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) all = parsed
  } catch {
    /* corrupt: start over */
  }
  all[id] = name
  try {
    storage.setItem(SLOT_KEY, JSON.stringify(all))
  } catch {
    /* quota or privacy mode */
  }
}
