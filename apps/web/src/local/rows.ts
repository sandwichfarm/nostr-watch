import { normalizeRelayUrl } from '../domain/relay-path.ts'
import { toRow, type RelayRow } from '../table/row.ts'
import { reachable, type Probe } from './protocol.ts'
import type { LocalState } from './monitor.ts'

// Probes arrive in small batches. Reuse the canonical keys and unchanged overlays during a large sweep.
const keys = new WeakMap<RelayRow, string | null>()
const displays = new WeakMap<Probe, { base: RelayRow; fallback: boolean; row: RelayRow }>()

/**
 * Build the display rows from untouched provider data every time. A local observation adds
 * one checker. Only when all live providers failed does it supply the primary state and RTT.
 */
export function withLocal(rows: RelayRow[], local: LocalState): RelayRow[] {
  if (!local.results.size) return rows
  const remaining = new Map(local.results)
  const joined = rows.map((row) => {
    if (!keys.has(row)) keys.set(row, normalizeRelayUrl(row.url))
    const key = keys.get(row)
    const result = key ? remaining.get(key) : undefined
    if (!result) return row
    remaining.delete(key!)
    const cached = displays.get(result)
    if (cached?.base === row && cached.fallback === local.fallback) return cached.row
    const display: RelayRow = { ...row, seenBy: row.seenBy + 1, reportsN: (row.reportsN ?? row.seenBy) + 1 }
    if (local.fallback && result.at > row.lastSeen * 1000) {
      display.state = reachable(result) ? 'online' : 'offline'
      display.rtt = { open: result.open, read: result.read, write: null }
      display.monitor = 'local tests'
      if (reachable(result)) display.lastSeen = Math.floor(result.at / 1000)
    }
    displays.set(result, { base: row, fallback: local.fallback, row: display })
    return display
  })
  for (const p of remaining.values()) {
    const row = toRow({
      url: p.url,
      state: reachable(p) ? 'online' : 'offline',
      seenBy: 1,
      reportsN: 1,
      monitor: 'local tests',
      lastSeen: reachable(p) ? Math.floor(p.at / 1000) : 0,
      requirements: { auth: p.outcome === 'restricted' },
      rtt: { open: p.open, read: p.read, write: null },
    })
    if (row) joined.push(row)
  }
  return joined
}
