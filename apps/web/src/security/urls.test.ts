import { describe, expect, it } from 'vitest'
import { cssImageUrl, cssRelayMedia, safeHref, safeInternalHref } from './urls'

const PAYLOAD = 'http://x" onerror="alert(1)" x="'

describe('safeInternalHref', () => {
  it.each(['/', '/relays/', '/relays/wss/relay.damus.io/', '/relays/?q=a&b=c'])('accepts %s', (p) => {
    expect(safeInternalHref(p)).toBe(p)
  })
  it.each([
    '//evil.example/',
    '/\\evil.example/',
    'javascript:alert(1)',
    'https://example.com/',
    'relays/',
    '/a"onmouseover="x',
    '/a<script>',
    '/a\nb',
    '',
    null,
    42,
  ])('rejects %s', (p) => {
    expect(safeInternalHref(p)).toBe('')
  })
})

describe('safeHref', () => {
  it('passes internal paths through the internal guard', () => {
    expect(safeHref('/about/')).toBe('/about/')
    expect(safeHref('//evil/')).toBe('')
  })
  it('accepts public http(s) URLs', () => {
    expect(safeHref('https://github.com/sandwichfarm/nostr-watch')).toBe(
      'https://github.com/sandwichfarm/nostr-watch',
    )
  })
  it.each([
    PAYLOAD,
    'javascript:alert(1)',
    'data:text/html,x',
    'http://127.0.0.1/',
    'http://192.168.1.1/',
    'ftp://x/',
    42,
  ])('rejects %s', (u) => {
    expect(safeHref(u)).toBe('')
  })
})

describe('cssImageUrl', () => {
  it('wraps a safe image URL', () => {
    expect(cssImageUrl('https://example.com/a.png?x=1&y=2')).toBe(
      "url('https://example.com/a.png?x=1&amp;y=2')",
    )
  })
  it.each([
    "https://e.com/a.png') ; background:url('//evil",
    PAYLOAD,
    'javascript:alert(1)',
    'http://10.0.0.1/a.png',
    null,
  ])('rejects %s', (u) => {
    expect(cssImageUrl(u)).toBe('')
  })
})

describe('cssRelayMedia', () => {
  it('wraps a copied relay image path in url()', () => {
    expect(cssRelayMedia('/relay-media/0123456789abcdef-banner.webp')).toBe(
      "url('/relay-media/0123456789abcdef-banner.webp')",
    )
    expect(cssRelayMedia('/relay-media/0123456789abcdef-icon.webp')).toBe(
      "url('/relay-media/0123456789abcdef-icon.webp')",
    )
  })
  it('refuses anything that is not exactly a copy path', () => {
    for (const v of [
      'https://evil.example/x.webp',
      "/relay-media/0123456789abcdef-banner.webp') ; x: url('",
      '/relay-media/../secret.webp',
      '/relay-media/0123456789abcdef-banner.png',
      '',
      null,
      42,
    ])
      expect(cssRelayMedia(v)).toBe('')
  })
})
