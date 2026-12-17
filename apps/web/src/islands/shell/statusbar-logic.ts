// Pure helpers for the status bar health UI (M5.8).
export function relativeAge(fromSec: number, nowMs = Date.now()): string {
  const s = Math.max(0, Math.round(nowMs / 1000 - fromSec))
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86400)}d ago`
}

/** Next value in a cycle (motion mode quick switch); unknown current starts at the first. */
export const cycle = <T>(options: readonly T[], current: T): T =>
  options[(options.indexOf(current) + 1) % options.length]

export type SourceDot = 'live' | 'off' | 'down'
/** Dot state per source: disabled → off, breaker open/unavailable → down, otherwise live. */
export function sourceDots(
  sources: readonly string[],
  enabled: readonly string[],
  health: Record<string, string> = {},
): Record<string, SourceDot> {
  return Object.fromEntries(
    sources.map((s) => [
      s,
      !enabled.includes(s) ? 'off' : /open|unavailable|down/.test(health[s] ?? '') ? 'down' : 'live',
    ]),
  )
}

/** Collapse router health entries (`source:capability`) into one worst state per source. */
export function healthBySource(
  entries: Record<string, { source: string; state: string }>,
): Record<string, string> {
  const rank: Record<string, number> = { closed: 0, ok: 0, 'half-open': 1, unavailable: 2, open: 3 }
  const out: Record<string, string> = {}
  for (const e of Object.values(entries))
    if ((rank[e.state] ?? 0) >= (rank[out[e.source]] ?? -1)) out[e.source] = e.state
  return out
}
