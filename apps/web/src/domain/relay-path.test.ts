import { describe, expect, it } from 'vitest'
import { isBlockedRelay, normalizeRelayUrl, parseRelayUrl, relayFromPath, relayPath } from './relay-path'

const CORPUS = [
  'wss://relay.damus.io',
  'wss://nos.lol',
  'ws://relay.example.com:8080',
  'wss://relay.example.com/inbox',
  'wss://a.b.c.example/x/y',
  'wss://87.106.134.247:3355',
  'ws://abcdefghijklmnop234567abcdefghijklmnop234567abcdefghijklm.onion',
  'wss://[2001:db8::1]:7777',
]

describe('relay path codec', () => {
  it.each(CORPUS)('round-trips %s', (u) => {
    const p = relayPath(u)!
    expect(p).toMatch(/^\/relays\/wss?\//)
    expect(relayFromPath(p)).toBe(u)
    expect(relayFromPath(relayPath(u, 'checks'))).toBe(u)
  })
  it('normalises case, default ports and trailing slashes', () => {
    expect(normalizeRelayUrl('WSS://Relay.Damus.IO:443/')).toBe('wss://relay.damus.io')
    expect(normalizeRelayUrl('ws://x.example:80')).toBe('ws://x.example')
    expect(relayPath('wss://relay.damus.io')).toBe('/relays/wss/relay.damus.io/')
    expect(relayPath('wss://relay.damus.io', 'audit')).toBe('/relays/wss/relay.damus.io/audit/')
  })
  it.each([
    'https://relay.damus.io',
    'javascript:alert(1)',
    'wss://user:pass@relay.example',
    'wss://relay.example/?q=1',
    'wss://relay.example/#x',
    'wss://relay.example//evil',
    'wss://relay.example/../x',
    'wss://relay.example/a%2f',
    'wss://bad host',
    'wss://-bad.example',
    'wss://',
    '',
    `wss://${'a'.repeat(600)}`,
    42,
  ])('rejects %s', (u) => {
    expect(parseRelayUrl(u)).toBeNull()
    expect(relayPath(u)).toBeNull()
  })
  it('rejects unknown sub-pages and malformed paths', () => {
    expect(relayPath('wss://nos.lol', 'admin')).toBeNull()
    expect(relayFromPath('/operators/x/')).toBeNull()
    expect(relayFromPath(5)).toBeNull()
  })
  it('blocks local and private relays', () => {
    expect(isBlockedRelay('ws://127.0.0.1:7777')).toBe(true)
    expect(isBlockedRelay('ws://192.168.1.10')).toBe(true)
    expect(isBlockedRelay('ws://localhost:4869')).toBe(true)
    expect(isBlockedRelay('nope')).toBe(true)
    expect(isBlockedRelay('wss://relay.damus.io')).toBe(false)
  })
})
