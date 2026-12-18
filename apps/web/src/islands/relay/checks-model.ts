// M8.1 live checks: per-monitor rows for one relay, derived from NIP-66 30166 events held in the shared
// applesauce EventStore. Only plain rows (never events) reach component state.
import type { NostrEvent } from 'applesauce-core/helpers'
import { verifyEvent } from 'applesauce-core/helpers/event'
import type { Runtime } from '../../runtime/store.ts'
import { KIND_DISCOVERY } from '../../sources/nip66.ts'
import { relayKey } from '../../sources/contract.ts'

export type CheckRow = {
  monitor: string
  name: string
  href: string
  open: number | null
  read: number | null
  write: number | null
  at: number
  /** this monitor's 24 h open-rtt points on its own cadence (NIP-66 history), when it publishes history */
  spark?: number[]
}
export type CheckKey = 'monitor' | 'open' | 'read' | 'write' | 'at'
export const CHECK_KEYS: readonly CheckKey[] = ['monitor', 'open', 'read', 'write', 'at']
/** fields whose change flashes a cell */
export const FLASH_KEYS = ['open', 'read', 'write', 'at'] as const
export const MAX_ROWS = 64

const HEX64 = /^[0-9a-f]{64}$/
const ms = (v: unknown): number | null =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 600_000 ? v : null
const int = (s: string | undefined) => (s && /^\d{1,6}$/.test(s) ? ms(Number(s)) : null)

/** Parse the page's `data-checks` attribute (build-time rows); anything malformed is dropped. */
export function parseChecks(raw: string | undefined): CheckRow[] {
  let data: unknown
  try {
    data = JSON.parse(raw ?? '[]')
  } catch {
    return []
  }
  if (!Array.isArray(data)) return []
  const out: CheckRow[] = []
  for (const d of data.slice(0, MAX_ROWS)) {
    if (!d || typeof d !== 'object') continue
    const o = d as Record<string, unknown>
    if (typeof o.monitor !== 'string' || !HEX64.test(o.monitor)) continue
    if (typeof o.at !== 'number' || !Number.isInteger(o.at)) continue
    const href = typeof o.href === 'string' && /^\/monitors\/[a-z0-9]+\/$/.test(o.href) ? o.href : ''
    out.push({
      monitor: o.monitor,
      name: typeof o.name === 'string' ? o.name.slice(0, 60) : o.monitor.slice(0, 12),
      href,
      open: ms(o.open),
      read: ms(o.read),
      write: ms(o.write),
      at: o.at,
    })
  }
  return out
}

/** The `#d` values a monitor may have used for this relay (with and without the trailing slash). */
export function dVariants(url: string): string[] {
  const k = relayKey(url)
  const bare = k.endsWith('/') ? k.slice(0, -1) : k
  return [...new Set([url, k, bare])]
}

/** Newest 30166 per monitor for `url` → check values (rtt-open/read/write and created_at). */
export function checksFrom30166(
  events: NostrEvent[],
  url: string,
): Map<string, Pick<CheckRow, 'open' | 'read' | 'write' | 'at'>> {
  const key = relayKey(url)
  const newest = new Map<string, NostrEvent>()
  for (const e of events) {
    if (e.kind !== KIND_DISCOVERY || !HEX64.test(e.pubkey)) continue
    const d = e.tags.find((t) => t[0] === 'd')?.[1]
    if (!d || relayKey(d) !== key) continue
    const prev = newest.get(e.pubkey)
    if (!prev || e.created_at > prev.created_at) newest.set(e.pubkey, e)
  }
  const tag = (e: NostrEvent, n: string) => e.tags.find((t) => t[0] === n)?.[1]
  const out = new Map<string, Pick<CheckRow, 'open' | 'read' | 'write' | 'at'>>()
  for (const [m, e] of newest)
    out.set(m, {
      open: int(tag(e, 'rtt-open')),
      read: int(tag(e, 'rtt-read')),
      write: int(tag(e, 'rtt-write')),
      at: e.created_at,
    })
  return out
}

/** Merge live values over rows. Older reports never overwrite newer ones; new monitors are appended. */
export function mergeChecks(
  rows: CheckRow[],
  live: Map<string, Pick<CheckRow, 'open' | 'read' | 'write' | 'at'>>,
  nameOf: (monitor: string) => Pick<CheckRow, 'name' | 'href'>,
): { rows: CheckRow[]; changed: Map<string, string[]> } {
  const changed = new Map<string, string[]>()
  const next = rows.map((r) => {
    const v = live.get(r.monitor)
    if (!v || v.at < r.at) return r
    const n = { ...r, ...v }
    const diff = FLASH_KEYS.filter((k) => r[k] !== n[k])
    if (diff.length) changed.set(r.monitor, diff)
    return diff.length ? n : r
  })
  const known = new Set(rows.map((r) => r.monitor))
  for (const [m, v] of live) {
    if (known.has(m) || next.length >= MAX_ROWS) continue
    next.push({ monitor: m, ...nameOf(m), ...v })
    changed.set(m, [...FLASH_KEYS])
  }
  return { rows: next, changed }
}

/** Sort rows; nulls last; ties by monitor so the order is stable. */
export function sortChecks(rows: CheckRow[], key: CheckKey, desc = false): CheckRow[] {
  const val = (r: CheckRow) => (key === 'monitor' ? r.monitor : r[key])
  return [...rows].sort((a, b) => {
    const x = val(a)
    const y = val(b)
    if (x === y) return a.monitor < b.monitor ? -1 : a.monitor > b.monitor ? 1 : 0
    if (x === null) return 1
    if (y === null) return -1
    const c = x < y ? -1 : 1
    return desc ? -c : c
  })
}

export const relaysOf = (raw: string | undefined): string[] =>
  (raw ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^wss:\/\/[^\s/]+\/?$/i.test(s))
    .slice(0, 8)

/** Subscribe the shared pool for this relay's 30166 reports and feed `on` from the subscription itself. */
export function startChecksLive(
  rt: Runtime,
  relays: string[],
  url: string,
  on: (live: ReturnType<typeof checksFrom30166>) => void,
  now: () => number = () => Math.floor(Date.now() / 1000),
  ready?: () => void,
): () => void {
  const filter = { kinds: [KIND_DISCOVERY], '#d': dVariants(url), since: now() }
  // Live reports are merged straight from the relay subscription, so the table never waits on the persistent store
  // (an OPFS/IDB timeline can be slow to load); they still go into the store. `ready` fires once the subscription
  // is issued (the relay group does not surface EOSE).
  const events = new Map<string, NostrEvent>()
  const sub = rt.pool.subscription(relays, filter).subscribe({
    next: (e: NostrEvent) => {
      if (e.kind !== KIND_DISCOVERY || events.has(e.id) || !verifyEvent(e)) return
      events.set(e.id, e)
      void Promise.resolve()
        .then(() => rt.eventStore.add(e))
        .catch(() => {})
      const live = checksFrom30166([...events.values()], url)
      if (live.size) on(live)
    },
    error: () => {},
  })
  ready?.()
  return () => sub.unsubscribe()
}
