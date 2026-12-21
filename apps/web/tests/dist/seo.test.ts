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
  it('titles name the page, then the site', () => {
    const title = (html: string) => metaContent(html, /<title>([^<]+)<\/title>/) ?? ''
    expect(pages.filter(({ html }) => !/^.+ · nostr\.watch$/.test(title(html))).map((p) => p.f)).toEqual([])
    expect(title(read('index.html'))).toMatch(/^Nostr relays: /)
    expect(title(read('relays/index.html'))).toMatch(/^Nostr relay list: /)
  })
  it('the indexable pages of one relay have different titles and descriptions', () => {
    const relays = new Map<string, string[]>()
    for (const { f, html } of pages) {
      if (!/relays\/wss?\//.test(f) || isNoindex(html)) continue
      const relay = f.replace(/(\/(checks|info|geo))?\/index\.html$/, '')
      relays.set(relay, [...(relays.get(relay) ?? []), html])
    }
    expect(relays.size).toBeGreaterThan(30)
    const same = [...relays].filter(([, tabs]) =>
      [/<title>([^<]+)<\/title>/, /<meta name="description" content="([^"]+)"/].some(
        (re) => new Set(tabs.map((html) => metaContent(html, re))).size !== tabs.length,
      ),
    )
    expect(same.map(([relay]) => relay)).toEqual([])
  })
  it('social tags repeat the title and description, and detail pages carry their breadcrumb', () => {
    // text and attribute values escape quotes differently, so compare what they say
    const plain = (v?: string) => v?.replace(/&(?:#39|#34|quot|apos);/g, "'").replace(/"/g, "'")
    for (const { f, html } of pages) {
      const title = plain(metaContent(html, /<title>([^<]+)<\/title>/))
      const description = plain(metaContent(html, /<meta name="description" content="([^"]+)"/))
      for (const p of ['property="og', 'name="twitter']) {
        expect(plain(metaContent(html, new RegExp(`<meta ${p}:title" content="([^"]+)"`))), f).toBe(title)
        expect(plain(metaContent(html, new RegExp(`<meta ${p}:description" content="([^"]+)"`))), f).toBe(
          description,
        )
      }
      if (/relays\/wss?\/|npub1|software\/[^/]+\//.test(f)) expect(html, f).toContain('"BreadcrumbList"')
    }
  })
  it('audit and updates pages are noindex', () => {
    const audits = pages.filter(({ f }) => /\/(audit|updates)\/index\.html$/.test(f))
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
