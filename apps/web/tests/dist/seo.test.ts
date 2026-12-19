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
