// The sources page (mockups js/pages/sources.js): each live source's state, the one serving first, and the
// capability matrix. Pure, so the build renders the defaults and the page script repaints from the visitor's prefs.
import { CAPABILITIES } from './matrix.ts'
import { stateOf, type HealthState } from './health-log.ts'

export type LiveSource = 'nip66' | 'rest' | 'cvm'
export type SourceState = 'live' | 'off' | 'down'

/** The mockup's names (core: api · cvm · nip-66). */
export const SRC_NAME: Record<string, string> = { nip66: 'nip-66', rest: 'api', cvm: 'cvm' }
export const srcName = (s: string) => SRC_NAME[s] ?? s

/**
 * Each source's state and the first one serving. Disabled → off; a breaker open or the source unavailable →
 * down (statusbar-logic › sourceDots); otherwise live. Primary is the first live source in the visitor's order.
 */
export function sourceStates(
  order: readonly string[],
  enabled: readonly string[],
  health: Record<string, string> = {},
): { states: Record<string, SourceState>; primary: string } {
  const states: Record<string, SourceState> = {}
  for (const s of order)
    states[s] = !enabled.includes(s) ? 'off' : /open|unavailable|down/.test(health[s] ?? '') ? 'down' : 'live'
  return { states, primary: order.find((s) => states[s] === 'live') ?? 'snapshot' }
}

export type MatrixRow = { cap: string; can: readonly string[]; snapshot: boolean }

/**
 * Capability rows: what the router asks each source for (sources/matrix.ts), then the build's per-capability
 * routes (config sources.order: the live layer and the observations are NIP-66 only).
 */
export function matrixRows(routes: Readonly<Record<string, readonly string[]>> = {}): MatrixRow[] {
  const caps = [...new Set(Object.values(CAPABILITIES).flat())]
  const rows: MatrixRow[] = caps.map((cap) => ({
    cap,
    can: (['nip66', 'rest', 'cvm'] as const).filter((s) =>
      (CAPABILITIES[s] as readonly string[]).includes(cap),
    ),
    snapshot: (CAPABILITIES.snapshot as readonly string[]).includes(cap),
  }))
  for (const [cap, can] of Object.entries(routes))
    if (!rows.some((r) => r.cap === cap)) rows.push({ cap, can: [...can], snapshot: false })
  return rows
}

export type Cell = { text: string; cls: string }

/** One row's cells in the visitor's order, then the snapshot (mockup: ✓ serving · › next in line). */
export function matrixCells(
  row: MatrixRow,
  order: readonly string[],
  states: Record<string, SourceState>,
): { cells: Cell[]; snapshot: Cell } {
  const serving = order.find((s) => row.can.includes(s) && states[s] === 'live')
  const cells = order.map((s): Cell => {
    if (!row.can.includes(s)) return { text: '—', cls: 'faint' }
    if (s === serving) return { text: '✓ serving', cls: 'ok-text' }
    if (states[s] === 'down') return { text: '✕ down', cls: 'bad-text' }
    if (states[s] === 'off') return { text: 'off', cls: 'muted' } // words, so AA contrast (faint is for dashes)
    return { text: '›', cls: 'muted' }
  })
  const snapshot: Cell = !row.snapshot
    ? { text: '—', cls: 'faint' }
    : serving
      ? { text: '›', cls: 'muted' }
      : { text: '✓ serving', cls: 'warn-text' }
  return { cells, snapshot }
}

/** "6h" → seconds (the snapshot cadence); unknown units → 0. */
export function cadenceSeconds(c: string): number {
  const m = /^(\d+)([mhd])$/.exec(c)
  return m ? Number(m[1]) * { m: 60, h: 3600, d: 86400 }[m[2] as 'm' | 'h' | 'd'] : 0
}

/** hh:mm:ss UTC (mockups core.js › clock). */
export const clockUtc = (sec: number) => new Date(sec * 1000).toISOString().slice(11, 19)

/**
 * The health record's per-source state in the words `sourceStates` reads: 'down' when the source's last outcome
 * is a failure from the last 10 minutes (an older one no longer says anything about now).
 */
export function healthStates(h: Readonly<HealthState>, now = Date.now()): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, r] of Object.entries(h.sources)) if (stateOf(r, now) === 'down') out[k] = 'down'
  return out
}
