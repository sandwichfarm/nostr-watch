import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { htmlFiles, isStub, read } from './helpers.ts'

const sha = (t: string) => `'sha256-${createHash('sha256').update(t, 'utf8').digest('base64')}'`

describe('csp', () => {
  const pages = htmlFiles().map((f) => ({ f, html: read(f) }))
  it('every page has a CSP meta tag', () => {
    expect(
      pages
        .filter(({ html }) => !/<meta http-equiv="Content-Security-Policy" content="[^"]+"/.test(html))
        .map((p) => p.f),
    ).toEqual([])
  })
  it('every inline executable script is hashed in the page CSP', () => {
    for (const { f, html } of pages.filter((p) => !isStub(p.html)).slice(0, 300)) {
      const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/
        .exec(html)![1]!
        .replace(/&#39;/g, "'")
      expect(csp, f).not.toMatch(/script-src[^;]*'unsafe-(inline|eval)'/)
      for (const m of html.matchAll(
        /<script(?![^>]*\bsrc=)(?![^>]*type="application\/ld\+json")[^>]*>([\s\S]*?)<\/script>/g,
      ))
        expect(csp, f).toContain(sha(m[1]!))
    }
  })
  it('production CSP has no loopback or plain ws: source (test builds add ws://127.0.0.1:* only)', () => {
    for (const { f, html } of pages) {
      const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1] ?? ''
      expect(csp, f).not.toMatch(/127\.0\.0\.1|localhost|\bws:\/\//)
    }
  })
  it('no inline event handlers or javascript: urls', () => {
    for (const { f, html } of pages) {
      expect(html, f).not.toMatch(/\son[a-z]+="/i)
      expect(html, f).not.toMatch(/(href|src)="\s*javascript:/i)
    }
  })
})

describe('napplet frame documents', () => {
  // The slot shell gets its own policy: Kehto refuses to host unless frame-src is exactly 'none'
  // (the napplet's srcdoc frame can't be navigated anywhere), and it has no inline script at all.
  // Napplet bundles ship as napplet.txt (text/plain), so they can never load as same-origin pages.
  it('the shell locks frames and runs no inline script', () => {
    const html = read('napplets/shell/index.html')
    const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/
      .exec(html)![1]!
      .replace(/&#39;/g, "'")
    expect(csp).toMatch(/frame-src 'none'/)
    expect(csp).toMatch(/script-src 'self'(;|$)/)
    expect(html).toMatch(/<meta name="robots" content="noindex"/)
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/)
    expect(htmlFiles().filter((f) => /napplets\/monitor-/.test(f))).toEqual([])
  })
})
