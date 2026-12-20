import { describe, expect, it } from 'vitest'
import { htmlFiles, isStub, read } from './helpers.ts'

describe('redirect stubs', () => {
  const stubs = htmlFiles()
    .map((f) => ({ f, html: read(f) }))
    .filter(({ html }) => isStub(html))
  it('exist for old paths', () => {
    const names = stubs.map((s) => s.f)
    for (const p of [
      'reload',
      'mobile',
      'unsupported',
      'relays/geography',
      'relays/isps',
      'relays/software',
      'relays/find',
    ])
      expect(names).toContain(`${p}/index.html`)
  })
  it('only ever point on-site, and are noindex', () => {
    for (const { f, html } of stubs) {
      const to = /http-equiv="refresh" content="0; url=([^"]*)"/.exec(html)?.[1]
      expect(to, f).toMatch(/^\/(?![/\\])[^"'<>]*$/)
      expect(html).toContain('<meta name="robots" content="noindex"')
    }
  })
})
