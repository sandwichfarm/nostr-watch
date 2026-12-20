import { describe, expect, it } from 'vitest'
import { htmlFiles, isFrameDoc, isNoindex, isStub, metaContent, read } from './helpers.ts'

describe('seo', () => {
  const pages = htmlFiles()
    .map((f) => ({ f, html: read(f) }))
    .filter(({ f, html }) => !isStub(html) && !isFrameDoc(f))
  it('every page has a title, description, canonical and JSON-LD', () => {
    const bad = pages.filter(
      ({ html }) =>
        !/<title>[^<]{3,}<\/title>/.test(html) ||
        !metaContent(html, /<meta name="description" content="([^"]{10,})"/) ||
        !/<link rel="canonical" href="https?:\/\/[^"]+\/"/.test(html) ||
        !/<script type="application\/ld\+json">/.test(html),
    )
    expect(bad.map((p) => p.f)).toEqual([])
  })
  it('titles name the page, then the site once', () => {
    const titles = pages.map(({ html }) => metaContent(html, /<title>([^<]+)<\/title>/)!)
    expect(titles.filter((t) => t.split(' · ').filter((p) => p === 'nostr.watch').length !== 1)).toEqual([])
    expect(metaContent(read('index.html'), /<title>([^<]+)<\/title>/)).toMatch(
      /^Nostr relays: .+ · nostr\.watch$/,
    )
    expect(metaContent(read('relays/index.html'), /<title>([^<]+)<\/title>/)).toMatch(/^Nostr relay list: /)
  })
  it('each indexable page of a relay has its own title and description', () => {
    const relay = pages.filter(({ f, html }) => /relays\/wss?\//.test(f) && !isNoindex(html))
    const titles = relay.map(({ html }) => metaContent(html, /<title>([^<]+)<\/title>/))
    const descriptions = relay.map(({ html }) =>
      metaContent(html, /<meta name="description" content="([^"]+)"/),
    )
    expect(relay.length).toBeGreaterThan(100)
    expect(new Set(titles).size).toBe(titles.length)
    expect(new Set(descriptions).size).toBe(descriptions.length)
  })
  it('social tags repeat the title and description, and detail pages carry their breadcrumb', () => {
    for (const { f, html } of pages) {
      const title = metaContent(html, /<title>([^<]+)<\/title>/)
      const description = metaContent(html, /<meta name="description" content="([^"]+)"/)
      for (const p of ['property="og', 'name="twitter']) {
        expect(metaContent(html, new RegExp(`<meta ${p}:title" content="([^"]+)"`)), f).toBe(title)
        expect(metaContent(html, new RegExp(`<meta ${p}:description" content="([^"]+)"`)), f).toBe(
          description,
        )
      }
      if (/relays\/wss?\/|npub1|software\/[^/]+\//.test(f)) expect(html, f).toContain('"BreadcrumbList"')
    }
  })
  it('audit pages are noindex', () => {
    const audits = pages.filter(({ f }) => /\/audit\/index\.html$/.test(f))
    expect(audits.length).toBeGreaterThan(10)
    expect(audits.filter(({ html }) => !isNoindex(html))).toEqual([])
  })
  it('json-ld parses', () => {
    for (const { html } of pages.slice(0, 200)) {
      const ld = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)![1]!
      expect(() => JSON.parse(ld)).not.toThrow()
    }
  })
  it('fallback and preferences are noindex', () => {
    expect(isNoindex(read('relays/_/index.html'))).toBe(true)
    expect(isNoindex(read('preferences/index.html'))).toBe(true)
  })
  it('the comparison page is noindex', () => {
    expect(isNoindex(read('compare/index.html'))).toBe(true)
  })
  it('the sitemap lists exactly the indexable pages, by canonical URL', () => {
    const locs = [...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]!)
    const canonicals = pages
      .filter(({ html }) => !isNoindex(html))
      .map(({ html }) => metaContent(html, /<link rel="canonical" href="([^"]+)"/)!)
    expect(locs.length).toBeGreaterThan(100)
    expect(locs.toSorted()).toEqual(canonicals.toSorted())
  })
  it('robots.txt points at the sitemap', () => {
    expect(read('robots.txt')).toMatch(/^Sitemap: https?:\/\/[^/]+\/sitemap\.xml$/m)
  })
})
