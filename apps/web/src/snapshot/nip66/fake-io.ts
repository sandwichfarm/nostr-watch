// Test double for RelayIo: in-memory relays with NIP-01 filter matching, a clamped max page (like real relays),
// optional NIP-77, and scriptable failures. Used by the fetch and collect unit tests.
import type { RawEvent } from '../schema.ts'
import type { Filter, RelayIo } from './io.ts'

export interface FakeRelay {
  events: RawEvent[]
  /** the relay's own max_limit: REQ limits above it are clamped */
  maxLimit?: number
  nip77?: boolean
  /** sync starts but never finishes in time */
  syncHangs?: boolean
  /** every REQ fails */
  down?: boolean
}

export function matches(e: RawEvent, f: Filter): boolean {
  if (f.ids && !f.ids.includes(e.id)) return false
  if (f.kinds && !f.kinds.includes(e.kind)) return false
  if (f.authors && !f.authors.includes(e.pubkey)) return false
  if (f.since !== undefined && e.created_at < f.since) return false
  if (f.until !== undefined && e.created_at > f.until) return false
  for (const [k, v] of Object.entries(f)) {
    if (!k.startsWith('#') || !Array.isArray(v)) continue
    const name = k.slice(1)
    if (!e.tags.some((t) => t[0] === name && (v as string[]).includes(t[1]!))) return false
  }
  return true
}

export function fakeIo(relays: Record<string, FakeRelay>) {
  const calls: { url: string; op: 'req' | 'sync'; filter: Filter }[] = []
  const io: RelayIo = {
    async req(url, filter) {
      calls.push({ url, op: 'req', filter })
      const r = relays[url]
      if (!r || r.down) return { events: [], eose: false, error: 'connection failed' }
      const limit = Math.min(filter.limit ?? Infinity, r.maxLimit ?? Infinity)
      const hits = r.events
        .filter((e) => matches(e, filter))
        .sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? -1 : 1))
        .slice(0, limit)
      return { events: hits, eose: true }
    },
    async sync(url, filter, have) {
      calls.push({ url, op: 'sync', filter })
      const r = relays[url]
      if (!r || r.down) return { events: [], complete: false, error: 'connection failed' }
      if (!r.nip77)
        return { events: [], complete: false, unsupported: true, error: 'Relay does not support NIP-77' }
      const held = new Set(have.map((e) => e.id))
      const missing = r.events.filter((e) => matches(e, filter) && !held.has(e.id))
      if (r.syncHangs) return { events: missing.slice(0, 1), complete: false, error: 'timeout after 1 ms' }
      return { events: missing, complete: true }
    },
    close() {},
  }
  return { io, calls }
}
