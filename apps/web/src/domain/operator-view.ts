// Operator views (mockups js/pages/operators.js, operator.js): what the list row and the operator page show,
// derived from the snapshot's relays the operator runs. Only the snapshot's own fields: nothing is invented.
import { identiconCells } from './pastel.ts'

export interface OperatorRelay {
  url: string
  state: 'online' | 'stale' | 'offline'
  cc: string | null
  isp: string | null
  software: { family: string | null }
  rtt: { open: number | null }
}

export interface OperatorSummary {
  /** relays the operator runs that are in this snapshot and online */
  online: number
  /** software family → relays, in the order the operator's relays first show it (as the mockup renders it) */
  software: [string, number][]
  /** lowercase ISO codes, first seen first */
  countries: string[]
  /** hosting (the relay's ISP) → relays, first-seen order; "unknown" where no monitor reported one */
  hosting: [string, number][]
  /** the mockup's median: the middle of the sorted open RTTs (upper middle for an even count) */
  medianOpen: number | null
}

/** label → count, in first-seen order (the mockup's object keys, rendered unsorted) */
const tally = (values: string[]): [string, number][] => {
  const c = new Map<string, number>()
  for (const v of values) c.set(v, (c.get(v) ?? 0) + 1)
  return [...c]
}

export function operatorSummary(relays: readonly OperatorRelay[]): OperatorSummary {
  const opens = relays.flatMap((r) => (r.rtt.open ? [r.rtt.open] : [])).sort((a, b) => a - b)
  return {
    online: relays.filter((r) => r.state === 'online').length,
    software: tally(relays.flatMap((r) => (r.software.family ? [r.software.family] : []))),
    countries: [...new Set(relays.flatMap((r) => (r.cc ? [r.cc.toLowerCase()] : [])))],
    hosting: tally(relays.map((r) => r.isp ?? 'unknown')),
    medianOpen: opens.length ? opens[Math.floor(opens.length / 2)]! : null,
  }
}

/** The relays an operator runs, in the snapshot's order. */
export const operatorRelays = <R extends { url: string }>(
  all: readonly R[],
  urls: readonly string[],
): R[] => {
  const set = new Set(urls)
  return all.filter((r) => set.has(r.url))
}

/**
 * The mockup's software mix (operators.js › mix): the top three families, most first, as shares of all the operator's
 * relays (so with more families the bar does not fill), in the share colours.
 */
export const SHARE_COLORS = [
  'var(--primary)',
  'var(--live)',
  'color-mix(in srgb, var(--primary) 55%, var(--bg))',
] as const
export function softwareMix(software: readonly [string, number][]): { label: string; pct: number }[] {
  const tot = software.reduce((a, [, n]) => a + n, 0)
  // most first; equal counts keep their first-seen order (a stable sort, as the mockup's)
  const top = [...software].sort((a, b) => b[1] - a[1]).slice(0, 3)
  return tot ? top.map(([label, n]) => ({ label, pct: (n / tot) * 100 })) : []
}

/**
 * A pubkey's identicon (mockups core.js › identicon for a non-URL seed): the same mirrored 5×5 cells as a
 * relay's, in one of three marks chosen by the seed's hash (0 lit, 1 live, 2 muted).
 */
export function operatorIdent(pubkey: string): { cells: [number, number][]; tone: 0 | 1 | 2 } {
  let x = 2166136261
  for (const c of pubkey) {
    x ^= c.charCodeAt(0)
    x = Math.imul(x, 16777619)
  }
  return { cells: identiconCells(pubkey), tone: ((x >>> 0) % 3) as 0 | 1 | 2 }
}
