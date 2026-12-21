// What changed on the relays, from the `C` tags relaymon puts on a kind 1066 check (nip66-docs/nip66/tags-reference.md
// › Relaymon change index): ["C", field, before, after], or ["C", field] when the pair was too long to publish.
// The monitor has already compared each document with the last good one, so a failed fetch or an outage has no `C` tag
// and nothing is reconciled here. The build and the browser (layouts/home-changes.ts) ask for the same events and read
// them the same way. Pure and deterministic.
import { text } from '../domain/format.ts'
import type { RawEvent } from './schema.ts'

export const CHANGE_FIELDS = ['software', 'version', 'pubkey', 'self', 'nips', 'name'] as const
export type ChangeField = (typeof CHANGE_FIELDS)[number]

/** How far back changes are listed (s). A display range: freshness never uses it. */
export const CHANGE_RANGE_S = 86400

/** The checks that saw a change, over the range: relays index `C` by its first value, the field. */
export const changesFilter = (now: number) => ({
  kinds: [1066],
  '#C': [...CHANGE_FIELDS] as string[],
  since: now - CHANGE_RANGE_S,
})

export interface RelayChange {
  url: string
  field: ChangeField
  /** when the monitor published it (unix s) */
  at: number
  monitor: string
  /** the earlier value; null when the field was not set, absent when the monitor didn't publish it */
  from?: string | null
  /** the new value; null when the field was removed, absent when the monitor didn't publish it */
  to?: string | null
  /** field `nips`: newly supported and no longer supported; absent when the monitor didn't publish the lists */
  added?: number[]
  removed?: number[]
}

type ChangeEvent = Pick<RawEvent, 'id' | 'pubkey' | 'kind' | 'created_at' | 'tags'>

export interface ChangesInput {
  events: readonly ChangeEvent[]
  /** the monitors that count */
  monitors: { has(pubkey: string): boolean }
  now: number
  /** a relay URL as a monitor wrote it → the URL to list it under; null leaves the relay out */
  url: (raw: string) => string | null
}

const HEX64 = /^[0-9a-f]{64}$/
export const MAX_VALUE = 200
const isField = (v: string | undefined): v is ChangeField => CHANGE_FIELDS.includes(v as ChangeField)

const isNip = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < 100000
function nipList(v: string): number[] | null {
  try {
    const a: unknown = JSON.parse(v)
    return Array.isArray(a) && a.every(isNip) ? a : null
  } catch {
    return null
  }
}

/** Whether a published value has the shape its field promises; '' is a field that was not set. */
function valid(field: ChangeField, v: string): boolean {
  if (field === 'nips') return nipList(v) !== null
  return (field !== 'pubkey' && field !== 'self') || v === '' || HEX64.test(v)
}

export type Pair = { field: ChangeField; from?: string; to?: string }

/** An event's `C` tags. One with a value its field can't have is dropped; one without values is a change all the same. */
export function changeTags(tags: readonly string[][]): Pair[] {
  return tags.flatMap(([name, field, from, to]): Pair[] => {
    if (name !== 'C' || !isField(field)) return []
    if (from === undefined || to === undefined) return [{ field }]
    return valid(field, from) && valid(field, to) ? [{ field, from, to }] : []
  })
}

const shown = (v: string) => text(v, MAX_VALUE) || null

export function toChange(p: Pair): Pick<RelayChange, 'from' | 'to' | 'added' | 'removed'> {
  if (p.field === 'nips') {
    if (p.from === undefined || p.to === undefined) return {}
    const [from, to] = [nipList(p.from)!, nipList(p.to)!]
    return { added: to.filter((n) => !from.includes(n)), removed: from.filter((n) => !to.includes(n)) }
  }
  return {
    ...(p.from !== undefined ? { from: shown(p.from) } : {}),
    ...(p.to !== undefined ? { to: shown(p.to) } : {}),
  }
}

/** The same outcome, whichever monitor saw it */
const outcome = (c: RelayChange) => JSON.stringify([c.to, c.added, c.removed])

/** Relay changes over the range, newest first: at most one per relay and field, net. */
export function deriveChanges(i: ChangesInput): RelayChange[] {
  const net = new Map<string, Pair & { url: string; monitor: string; at: number }>()
  const events = i.events
    .filter(
      (e) =>
        e.kind === 1066 &&
        i.monitors.has(e.pubkey) &&
        e.created_at >= i.now - CHANGE_RANGE_S &&
        e.created_at <= i.now + 300,
    )
    .sort((a, b) => a.created_at - b.created_at || (a.id < b.id ? -1 : 1))
  for (const e of events) {
    const pairs = changeTags(e.tags)
    const r = pairs.length ? e.tags.find((t) => t[0] === 'r')?.[1] : undefined
    const url = r ? i.url(r) : null
    if (!url) continue
    for (const p of pairs) {
      const id = `${e.pubkey} ${p.field} ${url}`
      const first = net.get(id)
      // from where the first change started to where the last one ended
      net.set(id, { ...p, from: first ? first.from : p.from, url, monitor: e.pubkey, at: e.created_at })
    }
  }
  // several monitors can see the same change: the first to see it says when; where they disagree, the newest wins
  const best = new Map<string, RelayChange>()
  for (const n of net.values()) {
    if (n.from !== undefined && n.from === n.to) continue // back where it started
    const next: RelayChange = { url: n.url, field: n.field, at: n.at, monitor: n.monitor, ...toChange(n) }
    const id = `${n.field} ${n.url}`
    const cur = best.get(id)
    if (!cur || (outcome(cur) === outcome(next) ? next.at < cur.at : next.at > cur.at)) best.set(id, next)
  }
  return [...best.values()].sort(
    (a, b) =>
      b.at - a.at ||
      (a.url < b.url ? -1 : a.url > b.url ? 1 : 0) ||
      CHANGE_FIELDS.indexOf(a.field) - CHANGE_FIELDS.indexOf(b.field),
  )
}
