import { describe, expect, it } from 'vitest'
import { exists, htmlFiles, isFrameDoc, isNoindex, isStub, metaContent, read } from './helpers.ts'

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
  it('the comparison page is noindex and not in the sitemap', () => {
    expect(isNoindex(read('compare/index.html'))).toBe(true)
    const map = read('sitemap-0.xml')
    expect(map).toContain('/relays/</loc>')
    expect(map).not.toContain('/compare/')
  })
  it('sitemap exists', () => {
    expect(exists('sitemap-index.xml')).toBe(true)
  })
})
