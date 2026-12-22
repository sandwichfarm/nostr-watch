// Software views (mockups js/pages/software.js, software-item.js, src/aggregate.py › software): what the list row
// and the family page show, derived from the snapshot's relays that run the family. Only the snapshot's own
// fields: nothing is invented.
import { encodeState, defaultState } from '../table/url-state.ts'
import type { Rule } from '../table/query.ts'
import { text } from './format.ts'
import { fmtN } from './monitor-view.ts'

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

/**
 * The relays table filtered to one family (the mockup's relays.html?preset=all&sw=…): a software rule in `f`, and
 * one for the version when the table's rules can name it exactly ("unknown" has no value to match, and a version
 * with a wildcard in it or past the glob's 64 characters would match others).
 */
export const softwareRelaysHref = (family: string, version?: string): string => {
  const items: Rule[] = [{ f: 'software', op: 'in', v: [family] }]
  if (version && version !== 'unknown' && version.length <= 64 && !/[*?]/.test(version))
    items.push({ f: 'version', op: 'glob', v: version })
  return `/relays/?${encodeState({ ...defaultState(), filter: { mode: 'and', items } })}`
}

/** How many versions the family page's bar names; every other version is in its last segment, "older". */
export const NAMED_VERSIONS = 4

/** The version share bar on the family page (software-item.js › vparts): the top four, then "older". */
export function versionParts(versions: readonly [string, number][]): SharePart[] {
  const parts: SharePart[] = versions.slice(0, NAMED_VERSIONS).map(([label, value]) => ({ label, value }))
  if (versions.length > NAMED_VERSIONS)
    parts.push({ label: 'older', value: versions.slice(NAMED_VERSIONS).reduce((a, [, n]) => a + n, 0) })
  return parts
}

/** Which segment of that bar a relay is in: its version's place in the top four, else the "older" one. */
export function segmentOf(versions: readonly [string, number][]): (r: SoftwareRelay) => number {
  const named = new Map(versions.slice(0, NAMED_VERSIONS).map(([v], i) => [v, i]))
  return (r) => named.get(r.software.version ?? 'unknown') ?? NAMED_VERSIONS
}

/** A horizontal bar as drawn: its label, its width in % and its count. */
export type ScopeBar = [label: string, pct: number, count: string]

/** What the family page shows for some of its relays, as the text it draws (the browser only swaps it in). */
export interface SoftwareScope {
  /** "95 relays", or "95 of 433 relays" for a part of the family */
  shown: string
  /** deployed, online (%), median open (ms), operators, countries */
  vitals: string[]
  /** " of 433" beside a part's deployed count */
  of: string
  /** "80 of 95 located", empty when every relay is */
  located: string
  hosting: ScopeBar[]
  cc: ScopeBar[]
  /** the relays table on the same relays */
  href: string
  /** "60 fastest of 240 online", or "41 online" when the deployments table lists them all */
  listed: string
}

const scopeBars = (xs: readonly [string, number][], chars: number): ScopeBar[] => {
  const max = Math.max(1, ...xs.map(([, n]) => n))
  return xs.map(([label, n]) => [text(label, chars), Math.round((n / max) * 1000) / 10, fmtN(n)])
}

/**
 * The scope of `relays`: all `total` of a family's, or those of one segment of its bar (`version`, when it's one
 * version). `rows` is how many of them the deployments table lists.
 */
export function softwareScope(
  relays: readonly (SoftwareRelay & { geo: unknown })[],
  o: { family: string; total: number; rows: number; version?: string },
): SoftwareScope {
  const s = softwareSummary(relays)
  const n = relays.length
  const part = n < o.total
  const located = relays.filter((r) => r.geo).length
  return {
    shown: part ? `${fmtN(n)} of ${fmtN(o.total)} relays` : `${fmtN(n)} ${n === 1 ? 'relay' : 'relays'}`,
    vitals: [
      fmtN(n),
      n ? fmtN(Math.round((s.online / n) * 100)) : '—',
      fmtN(s.medianOpen),
      fmtN(s.operators),
      fmtN(s.countries),
    ],
    of: part ? ` of ${fmtN(o.total)}` : '',
    located: located < n ? `${fmtN(located)} of ${fmtN(n)} located` : '',
    hosting: scopeBars(s.hosting, 64),
    cc: scopeBars(s.cc, 8),
    href: softwareRelaysHref(o.family, o.version),
    listed:
      s.online > o.rows ? `${fmtN(o.rows)} fastest of ${fmtN(s.online)} online` : `${fmtN(s.online)} online`,
  }
}

/** The online relays by open RTT, fastest first: the deployments table's order. */
export const fastestOnline = <R extends Pick<SoftwareRelay, 'state' | 'rtt'>>(relays: readonly R[]): R[] =>
  relays.filter((r) => r.state === 'online').sort((a, b) => (a.rtt.open ?? 1e9) - (b.rtt.open ?? 1e9))

/**
 * The deployments table's rows: the first `limit` of all, and past those enough for each segment to have its first
 * `perSegment` (`extra`: listed only while the bar is on their segment), so a version shows its own deployments and
 * not just those among the family's fastest. `sorted` is in the table's order, which the rows keep. Few per segment:
 * a row is a lot of markup.
 */
export function segmentRows<R>(
  sorted: readonly R[],
  limit: number,
  perSegment: number,
  segment: (r: R) => number,
): { r: R; segment: number; extra: boolean }[] {
  const seen = new Map<number, number>()
  return sorted.flatMap((r, i) => {
    const seg = segment(r)
    const n = (seen.get(seg) ?? 0) + 1
    seen.set(seg, n)
    return i < limit || n <= perSegment ? [{ r, segment: seg, extra: i >= limit }] : []
  })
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
