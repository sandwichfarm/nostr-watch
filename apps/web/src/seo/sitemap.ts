import { agentPages } from '../agents/pages.ts'
import { softwareGitOf } from '../data/software-git.ts'
import { softwareGitPath } from '../domain/software-git.ts'
import { relayPath } from '../domain/relay-path.ts'
import type { Snapshot, SnapshotRelay } from '../snapshot/schema.ts'
import { canonical } from './meta.ts'
import { RELAY_TABS, isIndexedTab, monitorPath, operatorPath, softwarePath, type RelayTab } from './routes.ts'

/** The sitemap protocol's limit of URLs per file. */
export const MAX_URLS = 50_000

export interface SitemapEntry {
  path: string
  /** 0.1 to 1.0, relative to the site's other pages */
  priority: number
  /** unix seconds when the page's data last changed; null when the dataset can't tell */
  lastmod: number | null
}

const SECTIONS: Record<string, number> = {
  '/': 1,
  '/relays/': 0.9,
  '/monitors/': 0.8,
  '/operators/': 0.8,
  '/software/': 0.8,
  '/about/': 0.5,
  '/sources/': 0.4,
}
/** Pages whose content is the snapshot itself. */
const SNAPSHOT_PAGES = new Set(['/', '/relays/', '/monitors/', '/operators/', '/software/'])
/** How far a relay's sub-pages rank below its overview. */
const TAB_STEP: Record<RelayTab, number> = {
  '': 0,
  checks: 0.2,
  info: 0.2,
  geo: 0.3,
  audit: 0.3,
  updates: 0.3,
}

const round = (n: number) => Math.round(Math.min(1, Math.max(0.1, n)) * 10) / 10
/** n's share of max on a log scale, 0 to 1: relay counts are dominated by a few very large groups. */
const share = (n: number, max: number) => (max > 0 ? Math.log1p(n) / Math.log1p(max) : 0)
const most = (ns: number[]) => ns.reduce((a, b) => Math.max(a, b), 0)

/** Online relays rank by how many monitors see them (0.5 to 0.7), above stale (0.4) and offline (0.3) ones. */
function relayPriority(r: SnapshotRelay, maxSeen: number): number {
  if (r.state === 'online') return 0.5 + 0.2 * (maxSeen ? r.seenBy / maxSeen : 0)
  return r.state === 'stale' ? 0.4 : 0.3
}

/**
 * Every indexable page (agentPages without the noindex audit tabs; redirects are never listed), most important first.
 * Pages of equal priority keep the snapshot's order.
 */
export function sitemapEntries(snap: Snapshot, maxRelayPages: number): SitemapEntry[] {
  const at = snap.meta.snapshotAt
  const time = (t: number | null) => (t && t > 0 ? Math.min(t, at) : null)
  const ranks = new Map<string, Omit<SitemapEntry, 'path'>>()
  const rank = (path: string, priority: number, lastmod: number | null) => {
    if (!ranks.has(path)) ranks.set(path, { priority: round(priority), lastmod: time(lastmod) })
  }

  for (const [path, priority] of Object.entries(SECTIONS))
    rank(path, priority, SNAPSHOT_PAGES.has(path) ? at : null)

  const maxSeen = most(snap.relays.map((r) => r.seenBy))
  const seenAt = new Map(snap.relays.map((r) => [r.url, r.lastSeen]))
  const familySeen = new Map<string, number>()
  const unlisted = new Set<string>()
  for (const r of snap.relays) {
    const family = r.software.family
    if (family) familySeen.set(family, Math.max(familySeen.get(family) ?? 0, r.lastSeen))
    for (const { sub } of RELAY_TABS) {
      const path = relayPath(r.url, sub)
      if (path && !isIndexedTab(sub)) {
        unlisted.add(path)
        continue
      }
      // a new report changes the overview and the checks; nothing dates the other tabs' content
      const dated = sub === '' || sub === 'checks'
      if (path) rank(path, relayPriority(r, maxSeen) - TAB_STEP[sub], dated ? r.lastSeen : null)
    }
  }
  for (const m of snap.monitors) {
    const reporting = m.relaysSeen > 0 || (m.relaysReported ?? 0) > 0
    rank(monitorPath(m), reporting ? 0.6 : 0.3, m.lastReport ?? m.announced)
  }
  const maxRun = most(snap.operators.map((o) => o.relays.length))
  for (const o of snap.operators)
    rank(
      operatorPath(o),
      0.4 + 0.2 * share(o.relays.length, maxRun),
      most(o.relays.map((u) => seenAt.get(u) ?? 0)),
    )
  const maxDeployed = most(snap.software.map((s) => s.relays))
  for (const s of snap.software)
    rank(softwarePath(s), 0.4 + 0.2 * share(s.relays, maxDeployed), familySeen.get(s.family) ?? null)
  // a family's releases & commits page ranks just below the family page; its content dates from the repo's head
  for (const s of snap.software) {
    const git = softwareGitOf(s.family)
    if (git) rank(softwareGitPath(softwarePath(s)), 0.3 + 0.2 * share(s.relays, maxDeployed), git.head.at)
  }

  const paths = new Set(agentPages(snap, maxRelayPages).map((p) => p.path))
  return [...paths]
    .filter((path) => !unlisted.has(path))
    .map((path) => ({ path, ...(ranks.get(path) ?? { priority: 0.5, lastmod: null }) }))
    .sort((a, b) => b.priority - a.priority)
}

const XML: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }
const escapeXml = (s: string) => s.replace(/[&<>"']/g, (c) => XML[c]!)
const lastmodTag = (t: number | null) =>
  t ? `<lastmod>${new Date(t * 1000).toISOString().replace('.000Z', 'Z')}</lastmod>` : ''
const doc = (root: string, rows: string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<${root} xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join('\n')}\n</${root}>\n`

/**
 * The files to emit. One `sitemap.xml` while the URLs fit in it; past the limit it becomes an index of
 * `sitemap-1.xml`, `sitemap-2.xml`… (the deploy publishes `sitemap*` last, so keep that prefix).
 */
export function sitemapFiles(
  entries: SitemapEntry[],
  site: string,
  max = MAX_URLS,
): { name: string; body: string }[] {
  const loc = (path: string) => `<loc>${escapeXml(canonical(site, path))}</loc>`
  const urlset = (es: SitemapEntry[]) =>
    doc(
      'urlset',
      es.map(
        (e) =>
          `<url>${loc(e.path)}${lastmodTag(e.lastmod)}<priority>${e.priority.toFixed(1)}</priority></url>`,
      ),
    )
  if (entries.length <= max) return [{ name: 'sitemap', body: urlset(entries) }]
  const parts = Array.from({ length: Math.ceil(entries.length / max) }, (_, i) => ({
    name: `sitemap-${i + 1}`,
    entries: entries.slice(i * max, (i + 1) * max),
  }))
  const index = parts.map(
    (p) =>
      `<sitemap>${loc(`/${p.name}.xml`)}${lastmodTag(most(p.entries.map((e) => e.lastmod ?? 0)))}</sitemap>`,
  )
  return [
    { name: 'sitemap', body: doc('sitemapindex', index) },
    ...parts.map((p) => ({ name: p.name, body: urlset(p.entries) })),
  ]
}
