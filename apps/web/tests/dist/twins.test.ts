import { describe, expect, it } from 'vitest'
import { exists, htmlFiles, isNoindex, isStub, read, routeOf } from './helpers.ts'

describe('md/json twins', () => {
  const pages = htmlFiles()
    .map((f) => ({ f, html: read(f) }))
    .filter(({ html }) => !isStub(html) && !isNoindex(html))

  it('every indexable page has index.md and data.json', () => {
    const missing = pages
      .map(({ f }) => routeOf(f))
      .filter((r) => !exists(`${r}index.md`) || !exists(`${r}data.json`))
    expect(pages.length).toBeGreaterThan(100)
    expect(missing).toEqual([])
  })
  it('json twins parse and carry their path', () => {
    for (const { f } of pages.slice(0, 400)) {
      const r = routeOf(f)
      const j = JSON.parse(read(`${r}data.json`)) as { path: string; kind: string; data: unknown }
      expect(j.path).toBe(r)
      expect(j.data).toBeDefined()
    }
  })
  it('md twins start with a heading', () => {
    for (const { f } of pages.slice(0, 400)) expect(read(`${routeOf(f)}index.md`).startsWith('# ')).toBe(true)
  })
  it('llms.txt and robots.txt exist', () => {
    expect(read('llms.txt')).toMatch(/index\.md/)
    expect(read('robots.txt')).toMatch(/Sitemap: https?:\/\//)
  })
})
