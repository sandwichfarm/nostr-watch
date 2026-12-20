// Software views (mockups js/pages/software.js, software-item.js, src/aggregate.py › software): what the list row
// and the family page show, derived from the snapshot's relays that run the family. Only the snapshot's own
// fields: nothing is invented.
import { encodeState, defaultState } from '../table/url-state.ts'

export interface SoftwareRelay {
  state: 'online' | 'stale' | 'offline'
  cc: string | null
  isp: string | null
  operator: string | null
  software: { family: string | null; version: string | null; url: string | null }
  rtt: { open: number | null }
}

export interface SoftwareSummary {
  /** relays running the family that are online */
  online: number
  /** distinct operators (NIP-11 pubkey or 30166 p tag) */
  operators: number
  /** distinct countries */
  countries: number
  /** version → relays, most first; equal counts keep the order the relays first show them (Counter.most_common) */
  versions: [string, number][]
  /** ISP → relays (first 30 characters, "unknown" where none was reported), the top five */
  hosting: [string, number][]
  /** lowercase country code → relays, most first, the top five */
  cc: [string, number][]
  /** the median open RTT of the online relays (statistics.median, truncated) */
  medianOpen: number | null
  /** the most common http(s) software URL the relays report */
  repo: string | null
}

/** label → count, most first; a stable sort, so equal counts keep their first-seen order */
const ranked = (values: string[]): [string, number][] => {
  const c = new Map<string, number>()
  for (const v of values) c.set(v, (c.get(v) ?? 0) + 1)
  return [...c].sort((a, b) => b[1] - a[1])
}

/** Python's statistics.median, truncated to an integer as the mockup's int() does */
export function median(values: readonly number[]): number | null {
  const s = [...values].sort((a, b) => a - b)
  if (!s.length) return null
  const m = s.length >> 1
  return Math.trunc(s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2)
}

export function softwareSummary(relays: readonly SoftwareRelay[]): SoftwareSummary {
  const on = relays.filter((r) => r.state === 'online')
  const repo = ranked(
    relays.flatMap((r) => (r.software.url && /^https?:\/\//.test(r.software.url) ? [r.software.url] : [])),
  )[0]
  return {
    online: on.length,
    operators: new Set(relays.flatMap((r) => (r.operator ? [r.operator] : []))).size,
    countries: new Set(relays.flatMap((r) => (r.cc ? [r.cc] : []))).size,
    versions: ranked(relays.map((r) => r.software.version ?? 'unknown')),
    hosting: ranked(relays.map((r) => (r.isp ?? 'unknown').slice(0, 30))).slice(0, 5),
    cc: ranked(relays.flatMap((r) => (r.cc ? [r.cc.toLowerCase()] : []))).slice(0, 5),
    medianOpen: median(on.flatMap((r) => (r.rtt.open ? [r.rtt.open] : []))),
    repo: repo ? repo[0] : null,
  }
}

/** The relays running one family, in the snapshot's order. */
export const familyRelays = <R extends { software: { family: string | null } }>(
  all: readonly R[],
  family: string,
): R[] => all.filter((r) => r.software.family === family)

/** The Herfindahl–Hirschman index of the families' relay counts (aggregate.py › hhi), to three places. */
export function softwareHHI(counts: readonly number[]): number {
  const tot = counts.reduce((a, n) => a + n, 0)
  return tot ? Math.round(counts.reduce((a, n) => a + (n / tot) ** 2, 0) * 1000) / 1000 : 0
}

/** The version spread's bar heights in px (software.js › spread): the top six counts against the first, 2–14 px. */
export const spreadHeights = (counts: readonly number[]): number[] => {
  const v = counts.slice(0, 6)
  return v.map((n) => Math.max(2, (n / (v[0] || 1)) * 14))
}

export interface SharePart {
  label: string
  value: number
  /** a link the segment opens (the list's families); none for "other" */
  href?: string
}

/** Parts → widths in % and the "label n.n%" legend text (charts.js › shareBar). */
export const shareParts = (parts: readonly SharePart[]) => {
  const tot = parts.reduce((a, p) => a + p.value, 0) || 1
  return parts.map((p) => ({
    ...p,
    pct: (p.value / tot) * 100,
    text: `${p.label} ${((p.value / tot) * 100).toFixed(1)}%`,
  }))
}

/** The relays table filtered to one family (the mockup's relays.html?preset=all&sw=…): a software rule in `f`. */
export const softwareRelaysHref = (family: string): string =>
  `/relays/?${encodeState({ ...defaultState(), filter: { mode: 'and', items: [{ f: 'software', op: 'in', v: [family] }] } })}`

/** The version share bar on the family page (software-item.js › vparts): the top four, then "older". */
export function versionParts(versions: readonly [string, number][]): SharePart[] {
  const parts: SharePart[] = versions.slice(0, 4).map(([label, value]) => ({ label, value }))
  if (versions.length > 4)
    parts.push({ label: 'older', value: versions.slice(4).reduce((a, [, n]) => a + n, 0) })
  return parts
}

/** The list row's derived columns (software.js): online, operators, the most deployed version and the spread. */
export function softwareListFields(relays: readonly SoftwareRelay[]): {
  online: number
  operators: number
  top: string | null
  spread: number[]
} {
  const s = softwareSummary(relays)
  return {
    online: s.online,
    operators: s.operators,
    top: s.versions[0]?.[0] ?? null,
    spread: s.versions.slice(0, 6).map(([, n]) => n),
  }
}

export function softwareFamily(url: string | null | undefined): string | null {
  if (!url) return null
  const m = /(?:github|gitlab)\.com\/[^/]+\/([^/#?]+)/.exec(url)
  const name = (m ? m[1]! : url.replace(/\/+$/, '').split('/').pop()!).toLowerCase().replace(/\.git$/, '')
  return name.replace(/[^a-z0-9.-]/g, '-').slice(0, 40) || null
}
