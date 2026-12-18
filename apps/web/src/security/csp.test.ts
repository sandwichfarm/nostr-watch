import { describe, expect, it } from 'vitest'
import { buildCsp, cspHash } from './csp.ts'

describe('csp', () => {
  it('hashes inline script text', () => {
    expect(cspHash('x')).toMatch(/^'sha256-[A-Za-z0-9+/]+=*'$/)
    expect(cspHash('x')).not.toBe(cspHash('y'))
  })
  it('builds a strict policy', () => {
    const c = buildCsp({
      scriptHashes: ["'sha256-abc'"],
      restBase: 'https://api.example/v2',
      extraConnectSrc: ['ws://127.0.0.1:7777'],
    })
    expect(c).toContain("script-src 'self' 'sha256-abc'")
    expect(c).toContain("connect-src 'self' wss: https://api.example ws://127.0.0.1:7777")
    expect(c).toContain("object-src 'none'")
    expect(c).toContain("base-uri 'none'")
    expect(c).not.toContain('unsafe-eval')
    expect(c).not.toMatch(/script-src[^;]*unsafe-inline/)
  })
  it('astro dev only: inline scripts allowed and no hash listed (a hash would cancel unsafe-inline); builds stay strict (qol #9)', () => {
    const dev = buildCsp({ scriptHashes: ["'sha256-abc'"], dev: true })
    expect(dev).toMatch(/script-src 'self' 'unsafe-inline';/)
    expect(dev).not.toContain('sha256-abc')
    expect(dev).not.toContain('unsafe-eval')
    const build = buildCsp({ scriptHashes: ["'sha256-abc'"] })
    expect(build).toMatch(/script-src 'self' 'sha256-abc';/)
    expect(buildCsp({ scriptHashes: [], dev: false })).not.toMatch(/script-src[^;]*unsafe-inline/)
  })
  it('ignores non-http rest bases', () => {
    expect(buildCsp({ scriptHashes: [], restBase: 'javascript:alert(1)' })).toContain(
      "connect-src 'self' wss:;",
    )
    expect(buildCsp({ scriptHashes: [], restBase: 'not a url' })).toContain("connect-src 'self' wss:;")
    expect(buildCsp({ scriptHashes: [] })).toContain("connect-src 'self' wss:;")
    expect(buildCsp({ scriptHashes: [], extraConnectSrc: ['wss://a.example', 'javascript:x'] })).toContain(
      "connect-src 'self' wss: wss://a.example;",
    )
  })

  it('allows a loopback port wildcard for the local profile but rejects malformed ports', () => {
    const csp = buildCsp({
      scriptHashes: [],
      extraConnectSrc: ['ws://127.0.0.1:*', 'ws://127.0.0.1:*:*', 'ws://127.0.0.1:99999999'],
    })
    expect(csp).toContain("connect-src 'self' wss: ws://127.0.0.1:*;")
  })

  it('adds the loopback ws source only for test builds', () => {
    expect(buildCsp({ scriptHashes: [] })).not.toContain('127.0.0.1')
    expect(buildCsp({ scriptHashes: [], testBuild: false })).not.toContain('127.0.0.1')
    expect(buildCsp({ scriptHashes: [], testBuild: true })).toContain(
      "connect-src 'self' wss: ws://127.0.0.1:*;",
    )
    expect(buildCsp({ scriptHashes: [], testBuild: true, extraConnectSrc: ['ws://127.0.0.1:*'] })).toContain(
      "connect-src 'self' wss: ws://127.0.0.1:*;",
    )
  })

  it('never includes loopback origins in the production profile', async () => {
    const { PROFILES } = await import('../config/profiles.ts')
    const prod = (PROFILES as Record<string, { security?: { extraConnectSrc?: string[] } }>).production
    expect(JSON.stringify(prod ?? {})).not.toMatch(/127\.0\.0\.1|localhost/)
  })
})
