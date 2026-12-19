import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { exists, htmlFiles, isStub, read } from './helpers.ts'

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
  it('no built page allows inline scripts: the astro dev relaxation never ships (qol #9)', () => {
    const all = [...pages, { f: 'napplets/shell/index.html', html: read('napplets/shell/index.html') }]
    const loose = all.filter(({ html }) => {
      const csp =
        /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1]?.replace(/&#39;/g, "'") ?? ''
      // redirect stubs run no script at all (their policy has no script-src 'self'); every other page does
      return (
        /'unsafe-(inline|eval)'/.test(csp.replace(/style-src[^;]*/, '')) ||
        (!isStub(html) && !/script-src 'self'/.test(csp))
      )
    })
    expect(loose.map((p) => p.f)).toEqual([])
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
  // (the napplet's srcdoc frame can't be navigated anywhere), and it has no inline script of its own.
  // The srcdoc frame inherits this policy, so it allows exactly the prepared napplets' inline scripts
  // by hash and never 'unsafe-inline'. Napplet bundles ship as text, so they never load as same-origin pages.
  it('the shell locks frames, runs no inline script and hashes exactly the napplet srcdoc scripts', () => {
    const html = read('napplets/shell/index.html')
    const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/
      .exec(html)![1]!
      .replace(/&#39;/g, "'")
    expect(csp).toMatch(/frame-src 'none'/)
    const scriptSrc = /script-src ([^;]+)/.exec(csp)![1]!.trim().split(/\s+/)
    expect(scriptSrc[0]).toBe("'self'")
    expect(scriptSrc.join(' ')).not.toMatch(/unsafe-/)
    const expected = new Set<string>()
    for (const name of ['monitor-globe']) {
      const srcdoc = read(`napplets/${name}/srcdoc.txt`)
      const inline = [...srcdoc.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map(
        (m) => m[1]!,
      )
      expect(inline.length, name).toBeGreaterThan(0)
      for (const body of inline) expected.add(sha(body))
    }
    expect(new Set(scriptSrc.slice(1))).toEqual(expected)
    // the shell reads profiles from its listed relays (NAP-COMMON); the napplet's own document connects to nothing
    const connect = /connect-src ([^;]+)/.exec(csp)![1]!.split(/\s+/)
    expect(connect[0]).toBe("'self'")
    expect(connect.length).toBeGreaterThan(1)
    for (const origin of connect.slice(1)) expect(origin).toMatch(/^wss:\/\/[a-z0-9.-]+$/)
    const own = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(
      read('napplets/monitor-globe/srcdoc.txt'),
    )![1]!
    expect(own).toMatch(/connect-src 'none'/)
    expect(html).toMatch(/<meta name="robots" content="noindex"/)
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/)
    expect(htmlFiles().filter((f) => /napplets\/monitor-/.test(f))).toEqual([])
    // monitor-map is deprecated (PR #1024): monitor-globe draws the flat map too
    expect(exists('napplets/monitor-map')).toBe(false)
  })
})
