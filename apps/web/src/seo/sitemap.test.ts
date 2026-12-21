import { describe, expect, it } from 'vitest'
import { getSnapshot } from '../data/snapshot.ts'
import type { Snapshot, SnapshotRelay } from '../snapshot/schema.ts'
import { agentPages } from '../agents/pages.ts'
import { monitorPath, operatorPath } from './routes.ts'
import { sitemapEntries, sitemapFiles, type SitemapEntry } from './sitemap.ts'

const fixture = getSnapshot()
const AT = fixture.meta.snapshotAt
const A = 'a'.repeat(64)
const B = 'b'.repeat(64)

const relay = (host: string, over: Partial<SnapshotRelay>): SnapshotRelay => ({
  ...fixture.relays[0]!,
  url: `wss://${host}`,
  host,
  proto: 'wss',
  ...over,
})
const family = (name: string) => ({ url: null, family: name, version: null })
const snap: Snapshot = {
  ...fixture,
  relays: [
    relay('gone.test', { state: 'offline', seenBy: 8, lastSeen: AT - 9000, software: family('Big') }),
    relay('stale.test', { state: 'stale', seenBy: 8, lastSeen: AT - 5000, software: family('Big') }),
    relay('rare.test', { state: 'online', seenBy: 1, lastSeen: AT - 60, software: family('small one') }),
    relay('seen.test', { state: 'online', seenBy: 8, lastSeen: AT + 500, software: family('Big') }),
  ],
  monitors: [
    { ...fixture.monitors[0]!, pubkey: A, relaysSeen: 4, lastReport: AT - 10 },
    {
      ...fixture.monitors[0]!,
      pubkey: B,
      relaysSeen: 0,
      relaysReported: null,
      lastReport: null,
      announced: 77,
    },
  ],
  operators: [
    { pubkey: A, name: 'many', relays: ['wss://gone.test', 'wss://stale.test', 'wss://rare.test'] },
    { pubkey: B, name: 'unknown relay', relays: ['wss://elsewhere.test'] },
  ],
  software: [
    { family: 'Big', url: null, relays: 300, versions: {} },
    { family: 'small one', url: null, relays: 1, versions: {} },
    { family: 'small-one', url: null, relays: 1, versions: {} }, // same slug: one page
  ],
}
const entries = sitemapEntries(snap, 100)
const get = (path: string) => entries.find((e) => e.path === path)!

describe('sitemap entries', () => {
  it('lists every indexable page once', () => {
    const paths = entries.map((e) => e.path)
    expect(new Set(paths).size).toBe(paths.length)
    const pages = agentPages(snap, 100).map((p) => p.path)
    expect(new Set(paths)).toEqual(
      new Set(pages.filter((p) => !p.endsWith('/audit/') && !p.endsWith('/updates/'))),
    )
    expect(paths.filter((p) => p === '/software/small-one/')).toHaveLength(1)
  })
  it('follows the dataset and the page cap', () => {
    const capped = sitemapEntries(snap, 1).filter((e) => e.path.startsWith('/relays/ws'))
    expect(capped).toHaveLength(4)
  })
  it('runs from the home page down', () => {
    expect(entries.slice(0, 5).map((e) => e.path)).toEqual([
      '/',
      '/relays/',
      '/monitors/',
      '/operators/',
      '/software/',
    ])
    const ps = entries.map((e) => e.priority)
    expect(ps).toEqual([...ps].sort((a, b) => b - a))
    expect(Math.min(...ps)).toBeGreaterThanOrEqual(0.1)
  })
  it('ranks relays by state, then by how many monitors see them', () => {
    const p = (h: string) => get(`/relays/wss/${h}/`).priority
    expect([p('seen.test'), p('rare.test'), p('stale.test'), p('gone.test')]).toEqual([0.7, 0.5, 0.4, 0.3])
  })
  it('ranks a relay sub-page below its overview', () => {
    for (const sub of ['checks', 'info', 'geo'])
      expect(get(`/relays/wss/seen.test/${sub}/`).priority).toBeLessThan(
        get('/relays/wss/seen.test/').priority,
      )
  })
  it('ranks monitors that report, larger operators and common software higher', () => {
    expect(get(monitorPath(A)).priority).toBeGreaterThan(get(monitorPath(B)).priority)
    expect(get(operatorPath(A)).priority).toBeGreaterThan(get(operatorPath(B)).priority)
    expect(get('/software/big/').priority).toBeGreaterThan(get('/software/small-one/').priority)
  })
  it('dates pages from their own data, never after the snapshot', () => {
    expect(get('/').lastmod).toBe(AT)
    expect(get('/about/').lastmod).toBeNull()
    expect(get('/relays/wss/gone.test/').lastmod).toBe(AT - 9000)
    expect(get('/relays/wss/gone.test/checks/').lastmod).toBe(AT - 9000)
    expect(get('/relays/wss/gone.test/geo/').lastmod).toBeNull()
    expect(get('/relays/wss/gone.test/audit/')).toBeUndefined()
    expect(get('/relays/wss/seen.test/').lastmod).toBe(AT)
    expect(get(monitorPath(A)).lastmod).toBe(AT - 10)
    expect(get(monitorPath(B)).lastmod).toBe(77)
    expect(get(operatorPath(A)).lastmod).toBe(AT - 60)
    expect(get(operatorPath(B)).lastmod).toBeNull()
    expect(get('/software/small-one/').lastmod).toBe(AT - 60)
  })
})

describe('sitemap files', () => {
  const some = (n: number): SitemapEntry[] =>
    Array.from({ length: n }, (_, i) => ({ path: `/p${i}/`, priority: 0.5, lastmod: i || null }))

  it('is one urlset while the URLs fit', () => {
    const [f, ...rest] = sitemapFiles(
      [{ path: '/a&b/', priority: 1, lastmod: 0 }, ...some(2)],
      'https://x.test/',
    )
    expect(rest).toEqual([])
    expect(f!.name).toBe('sitemap')
    expect(f!.body).toContain('<url><loc>https://x.test/a&amp;b/</loc><priority>1.0</priority></url>')
    expect(f!.body).toContain('<lastmod>1970-01-01T00:00:01Z</lastmod>')
  })
  it('becomes an index past the protocol limit', () => {
    const files = sitemapFiles(some(50_001), 'https://x.test')
    expect(files.map((f) => f.name)).toEqual(['sitemap', 'sitemap-1', 'sitemap-2'])
    expect(files[0]!.body).toContain('<sitemapindex')
    expect(files[0]!.body).toContain(
      '<loc>https://x.test/sitemap-2.xml</loc><lastmod>1970-01-01T13:53:20Z</lastmod>',
    )
    expect(files.slice(1).map((f) => f.body.match(/<url>/g)!.length)).toEqual([50_000, 1])
  })
})
