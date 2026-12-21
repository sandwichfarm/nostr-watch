// One relay's updates over time, from the `C` tags relaymon puts on its kind 1066 checks (snapshot/changes.ts reads
// the same tags for the home page's last 24 hours, netted per relay). Here every update is kept as it happened: the
// relay page lists them newest first, the overview its latest few. Pure and deterministic.
import { CHANGE_FIELDS, changeTags, toChange, type ChangeField } from '../snapshot/changes.ts'
import { changePart, type ChangeLike, type ChangePart } from '../domain/home-view.ts'

/** How the updates are filtered: owner and self key read as one. */
export const UPDATE_GROUPS = ['software', 'version', 'nips', 'keys', 'name'] as const
export type UpdateGroup = (typeof UPDATE_GROUPS)[number]
export const groupOf = (f: ChangeField): UpdateGroup => (f === 'pubkey' || f === 'self' ? 'keys' : f)

/** A relay's updates asked of each relay: months of them for a busy relay, and a bound on one that ignores `#C`. */
export const UPDATES_LIMIT = 500
/** The same update seen by another monitor within this long is one update (s). */
export const SAME_UPDATE_S = 6 * 3600
const DAY_S = 86400
/** What "recent" counts on the tab's tiles (s). */
export const RECENT_S = 30 * DAY_S
/** The overview's panel */
export const PANEL_ROWS = 6

/** The checks that saw this relay change: `#r` in the forms monitors write it, `#C` by field. */
export const updatesFilter = (variants: string[]) => ({
  kinds: [1066],
  '#r': variants,
  '#C': [...CHANGE_FIELDS] as string[],
  limit: UPDATES_LIMIT,
})

export interface UpdateLine extends ChangePart {
  field: ChangeField
}
export interface RelayUpdate {
  /** the first check that saw it */
  id: string
  /** when it was first seen (unix s) */
  at: number
  /** the monitors that saw it, first first */
  monitors: string[]
  lines: UpdateLine[]
}

type UpdateEvent = { id: string; pubkey: string; kind: number; created_at: number; tags: string[][] }

export interface UpdatesInput {
  events: readonly UpdateEvent[]
  /** the monitors that count */
  monitors: { has(pubkey: string): boolean }
  /** a relay URL as a monitor wrote it → whether it is this relay */
  isRelay: (raw: string) => boolean
  family: (url: string) => string | null
  now: number
}

const ORDER: ChangeField[] = ['pubkey', 'self', 'software', 'version', 'nips', 'name']

/** Every update, newest first. Several monitors reporting the same change close together count once. */
export function relayUpdates(i: UpdatesInput): RelayUpdate[] {
  const events = i.events
    .filter((e) => e.kind === 1066 && i.monitors.has(e.pubkey) && e.created_at <= i.now + 300)
    .filter((e) => {
      const r = e.tags.find((t) => t[0] === 'r')?.[1]
      return r !== undefined && i.isRelay(r)
    })
    .sort((a, b) => a.created_at - b.created_at || (a.id < b.id ? -1 : 1))
  const out: (RelayUpdate & { sig: string })[] = []
  const seen = new Set<string>()
  for (const e of events) {
    if (seen.has(e.id)) continue
    seen.add(e.id)
    const pairs = changeTags(e.tags)
      .filter((p) => p.from === undefined || p.from !== p.to)
      .sort((a, b) => ORDER.indexOf(a.field) - ORDER.indexOf(b.field))
    const lines = pairs.flatMap((p): UpdateLine[] => {
      const c: ChangeLike = { url: '', field: p.field, at: e.created_at, ...toChange(p) }
      const part = changePart(c, i.family)
      return part ? [{ ...part, field: p.field }] : []
    })
    if (!lines.length) continue
    const sig = JSON.stringify(pairs)
    const same = out.find((u) => u.sig === sig && e.created_at - u.at <= SAME_UPDATE_S)
    if (same) {
      if (!same.monitors.includes(e.pubkey)) same.monitors.push(e.pubkey)
      continue
    }
    out.push({ id: e.id, at: e.created_at, monitors: [e.pubkey], lines, sig })
  }
  return out.reverse().map(({ sig: _, ...u }) => u)
}

export const groupsOf = (u: RelayUpdate): UpdateGroup[] => [...new Set(u.lines.map((l) => groupOf(l.field)))]

export interface UpdateStats {
  total: number
  last: number | null
  first: number | null
  /** updates in the last 30 days */
  recent: number
  /** updates per group, all and in the last 30 days */
  byGroup: Record<UpdateGroup, number>
  recentByGroup: Record<UpdateGroup, number>
  monitors: string[]
}

export function updateStats(updates: readonly RelayUpdate[], now: number): UpdateStats {
  const zero = () => Object.fromEntries(UPDATE_GROUPS.map((g) => [g, 0])) as Record<UpdateGroup, number>
  const byGroup = zero()
  const recentByGroup = zero()
  const monitors = new Set<string>()
  let recent = 0
  for (const u of updates) {
    const fresh = u.at >= now - RECENT_S
    if (fresh) recent++
    for (const g of groupsOf(u)) {
      byGroup[g]++
      if (fresh) recentByGroup[g]++
    }
    for (const m of u.monitors) monitors.add(m)
  }
  return {
    total: updates.length,
    last: updates[0]?.at ?? null,
    first: updates.at(-1)?.at ?? null,
    recent,
    byGroup,
    recentByGroup,
    monitors: [...monitors],
  }
}

export interface UpdateDay {
  key: string
  /** "fri, 18 dec" */
  label: string
  updates: RelayUpdate[]
}

/** Updates by the visitor's calendar day, newest first. */
export function byDay(updates: readonly RelayUpdate[], timeZone?: string): UpdateDay[] {
  const keyFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  const labelFmt = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })
  const days: UpdateDay[] = []
  for (const u of updates) {
    const d = new Date(u.at * 1000)
    const key = keyFmt.format(d)
    const last = days.at(-1)
    if (last?.key === key) last.updates.push(u)
    else days.push({ key, label: labelFmt.format(d).replace(',', '').toLowerCase(), updates: [u] })
  }
  return days
}

/** "18:47" in the visitor's time */
export const clock = (at: number, timeZone?: string): string =>
  new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hour12: false }).format(
    new Date(at * 1000),
  )

/** "apr 24", with the year when it isn't this one */
export function shortDate(at: number, now: number, timeZone?: string): string {
  const parts = (t: number) =>
    Object.fromEntries(
      new Intl.DateTimeFormat('en-GB', { timeZone, day: 'numeric', month: 'short', year: 'numeric' })
        .formatToParts(new Date(t * 1000))
        .map((p) => [p.type, p.value]),
    )
  const d = parts(at)
  const same = d.year === parts(now).year
  return `${d.month} ${d.day}${same ? '' : ` ${d.year}`}`.toLowerCase()
}
