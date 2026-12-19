// What changed on the relays, from kind 1066 delta tags (relaymon's delta/detector.ts, rstate's delta-detector.ts):
// software, version, owner key, self key, NIPs and name. RTT, DNS, geo and counters are never read.
//
// The tags are already a diff against the monitor's previous check, so nothing is compared relay by relay here. But a
// diff isn't always a change: when a relay's NIP-11 document fails to load once, every field is "removed", and "added"
// again at the next check. Those pairs are reconciled, so only a value that really differs is a change.
// Pure and deterministic.
import { text } from '../domain/format.ts'
import type { RawEvent } from './schema.ts'

export const CHANGE_FIELDS = ['software', 'version', 'pubkey', 'self', 'nips', 'name'] as const
export type ChangeField = (typeof CHANGE_FIELDS)[number]
type ValueField = Exclude<ChangeField, 'nips'>

export interface RelayChange {
  url: string
  field: ChangeField
  /** when the monitor published it (unix s) */
  at: number
  monitor: string
  /** the earlier value; null when the field was not set, absent when the events don't say what it was */
  from?: string | null
  /** the new value; null when the field was removed */
  to?: string | null
  /** field `nips`: newly supported and no longer supported */
  added?: number[]
  removed?: number[]
}

export interface ChangesInput {
  events: readonly RawEvent[]
  /** the monitors that count (those with a valid announcement in the build's set) */
  monitors: { has(pubkey: string): boolean }
  /** changes before this are left out: the start of the range whose events were all asked for */
  since: number
  now: number
  /** relay URL → the snapshot's relay key */
  key: (url: string) => string | null
  /** relay key → the snapshot's URL; relays it doesn't know are left out */
  urls: ReadonlyMap<string, string>
}

const HEX64 = /^[0-9a-f]{64}$/
export const MAX_VALUE = 200
/** NIP-11 fields that show whether a whole document came or went, not one field of it */
const DOCUMENT = new Set([
  'name',
  'description',
  'contact',
  'pubkey',
  'self',
  'software',
  'version',
  'icon',
  'banner',
])
/** Tag names → fields: relaymon flattens NIP-11 at the top level, rstate prefixes it and names a family. */
const FIELD: Record<string, ValueField> = {
  software: 'software',
  version: 'version',
  pubkey: 'pubkey',
  self: 'self',
  name: 'name',
  'software.family': 'software',
  'software.version': 'version',
  'nip11.software': 'software',
  'nip11.version': 'version',
  'nip11.pubkey': 'pubkey',
  'nip11.name': 'name',
}

/** An untrusted value, cleaned: null when it is empty, undefined for a key that isn't a key (nothing to show). */
function clean(field: ValueField, v: string | undefined): string | null | undefined {
  const s = text((v ?? '').replace(/\s+/g, ' '), MAX_VALUE)
  if (!s) return null
  if (field === 'pubkey' || field === 'self') return HEX64.test(s) ? s : undefined
  return s
}

const nip = (v: unknown): number | null => {
  const n = typeof v === 'string' && /^\d{1,5}$/.test(v) ? Number(v) : v
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < 100000 ? n : null
}
/** `[1,9,11]`: the whole list, published when the key itself appeared or vanished. Null for a single NIP. */
function nipList(v: string | undefined): Set<number> | null {
  if (!v?.startsWith('[')) return null
  try {
    const a: unknown = JSON.parse(v)
    return Array.isArray(a) ? new Set(a.map(nip).filter((n) => n !== null)) : null
  } catch {
    return null
  }
}

const asc = (xs: Iterable<number>) => [...xs].sort((a, b) => a - b)

/** One event's delta tags, by field. */
function read(e: RawEvent) {
  const values = new Map<ValueField, { sign: '+' | '-' | ''; value: string | null }>()
  const gone = new Set<string>()
  const came = new Set<string>()
  const added = new Set<number>()
  const removed = new Set<number>()
  let listAdded: Set<number> | null = null
  let listRemoved: Set<number> | null = null
  for (const [tag = '', v] of e.tags) {
    if (tag === 'N+' || tag === 'N-') {
      const n = nip(v)
      if (n !== null) (tag === 'N+' ? added : removed).add(n)
      continue
    }
    const sign = tag[0] === '+' || tag[0] === '-' ? tag[0] : ''
    const name = sign ? tag.slice(1) : tag
    if (sign && DOCUMENT.has(name)) (sign === '+' ? came : gone).add(name)
    if (name === 'supported_nips' && sign) {
      const list = nipList(v)
      const n = list ? null : nip(v)
      if (list && sign === '+') listAdded = list
      else if (list) listRemoved = list
      else if (n !== null) (sign === '+' ? added : removed).add(n)
      continue
    }
    const field = Object.hasOwn(FIELD, name) ? FIELD[name] : undefined
    const value = field && clean(field, v)
    if (field && value !== undefined) values.set(field, { sign, value })
  }
  return {
    values,
    added,
    removed,
    listAdded,
    listRemoved,
    /** the whole document came or went in this check */
    cameAll: came.size >= 3 || (listAdded !== null && came.size > 0),
    goneAll: gone.size >= 3 || (listRemoved !== null && gone.size > 0),
  }
}

/** One monitor's changes on one relay, oldest first, each field netted over the range. */
function changesOf(events: readonly RawEvent[]): Omit<RelayChange, 'url' | 'monitor'>[] {
  /** last known values; a field is absent while nothing has said what it is */
  const known = new Map<ValueField, string | null>()
  /** per field: the value at the start of the range (undefined: unknown) and the newest change */
  const net = new Map<ValueField, { from?: string | null; to: string | null; at: number }>()
  const set = (field: ValueField, to: string | null, at: number, from?: string | null) => {
    const before = known.has(field) ? known.get(field) : from
    known.set(field, to)
    if (before === to) return
    const n = net.get(field)
    // the first value the events name is where the change started; back at it, nothing changed
    const start = n && n.from !== undefined ? n.from : before
    if (start !== undefined && start === to) net.delete(field)
    else net.set(field, { ...(start !== undefined ? { from: start } : {}), to, at })
  }

  let list: Set<number> | null = null
  const nips = new Map<number, 1 | -1>()
  let nipsAt = 0
  const toggle = (n: number, d: 1 | -1, at: number) => {
    if (nips.get(n) === -d)
      nips.delete(n) // added, then removed again (or the reverse)
    else nips.set(n, d)
    nipsAt = at
    if (d === 1) list?.add(n)
    else list?.delete(n)
  }

  for (const e of [...events].sort((a, b) => a.created_at - b.created_at || (a.id < b.id ? -1 : 1))) {
    const at = e.created_at
    const d = read(e)
    // a monitor's first sight of a relay: everything is "added", nothing changed
    const first = e.tags.some((t) => t[0] === 'O' && t[1] === 'init')
    for (const [field, { sign, value }] of d.values) {
      if (first) known.set(field, value)
      else if (sign === '-' && d.goneAll) known.set(field, value)
      else if (sign === '-') set(field, null, at, value)
      else if (sign === '+' && d.cameAll && !known.has(field)) known.set(field, value)
      else if (sign === '+') set(field, value, at, null)
      else set(field, value, at)
    }
    if (d.listRemoved) list = d.listRemoved
    if (d.listAdded) {
      const now = d.listAdded
      if (list && !first) {
        const before = new Set(list)
        for (const n of now) if (!before.has(n)) toggle(n, 1, at)
        for (const n of before) if (!now.has(n)) toggle(n, -1, at)
      }
      list = new Set(now)
    }
    if (first) continue
    for (const n of d.added) if (!list?.has(n)) toggle(n, 1, at)
    for (const n of d.removed) if (!list || list.has(n)) toggle(n, -1, at)
  }

  const out: Omit<RelayChange, 'url' | 'monitor'>[] = [...net].map(([field, n]) => ({ field, ...n }))
  if (nips.size)
    out.push({
      field: 'nips',
      at: nipsAt,
      added: asc([...nips].filter(([, d]) => d === 1).map(([n]) => n)),
      removed: asc([...nips].filter(([, d]) => d === -1).map(([n]) => n)),
    })
  return out
}

/** The same outcome, whichever monitor saw it */
const outcome = (c: RelayChange) => JSON.stringify([c.to, c.added, c.removed])

/** Relay changes in [since, now], newest first: at most one per relay and field. */
export function deriveChanges(i: ChangesInput): RelayChange[] {
  const groups = new Map<string, { url: string; monitor: string; events: RawEvent[] }>()
  for (const e of i.events) {
    if (e.kind !== 1066 || !i.monitors.has(e.pubkey)) continue
    if (e.created_at < i.since || e.created_at > i.now + 300) continue
    const r = e.tags.find((t) => t[0] === 'r')?.[1]
    const k = r ? i.key(r) : null
    const url = k ? i.urls.get(k) : undefined
    if (!url) continue
    const id = `${e.pubkey} ${url}`
    const g = groups.get(id)
    if (g) g.events.push(e)
    else groups.set(id, { url, monitor: e.pubkey, events: [e] })
  }
  // several monitors can see the same change: the first to see it says when; where they disagree, the newest wins
  const best = new Map<string, RelayChange>()
  for (const { url, monitor, events } of groups.values())
    for (const c of changesOf(events)) {
      const next: RelayChange = { url, monitor, ...c }
      const id = `${c.field} ${url}`
      const cur = best.get(id)
      const wins = !cur || (outcome(cur) === outcome(next) ? next.at < cur.at : next.at > cur.at)
      if (wins) best.set(id, next)
    }
  return [...best.values()].sort(
    (a, b) =>
      b.at - a.at ||
      (a.url < b.url ? -1 : a.url > b.url ? 1 : 0) ||
      CHANGE_FIELDS.indexOf(a.field) - CHANGE_FIELDS.indexOf(b.field),
  )
}
