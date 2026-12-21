import { describe, expect, it } from 'vitest'
import { publicTarget } from './media.ts'

const PLACEHOLDER = '198.18.0.7'

describe('publicTarget', () => {
  it('wants every resolved address public', () => {
    expect(publicTarget('example.com', ['93.184.215.14'])).toBe(true)
    expect(publicTarget('example.com', ['93.184.215.14', '10.0.0.1'])).toBe(false)
    expect(publicTarget('example.com', [])).toBe(false)
  })

  it('refuses placeholder addresses unless synthetic DNS is on', () => {
    expect(publicTarget('example.com', [PLACEHOLDER])).toBe(false)
    expect(publicTarget('example.com', [PLACEHOLDER], true)).toBe(true)
    expect(publicTarget('example.com', ['198.19.255.255'], true)).toBe(true)
  })

  it('keeps every other private range refused with synthetic DNS on', () => {
    for (const a of [
      '127.0.0.1',
      '10.0.0.1',
      '192.168.1.1',
      '169.254.169.254',
      '198.20.0.1',
      '::1',
      'fd00::1',
    ])
      expect(publicTarget('example.com', [a], true), a).toBe(a === '198.20.0.1')
    expect(publicTarget('example.com', [PLACEHOLDER, '10.0.0.1'], true)).toBe(false)
  })

  it('refuses a private address written as the host, in any spelling', () => {
    for (const h of [PLACEHOLDER, '10.0.0.1', '2130706433', '0x7f.1', '127.1', '[::1]', '::1'])
      expect(publicTarget(h, [PLACEHOLDER], true), h).toBe(false)
  })

  it('refuses local names with synthetic DNS on', () => {
    for (const h of [
      'localhost',
      'router',
      'nas.local',
      'nas.local.',
      'metadata.google.internal',
      'x.home.arpa',
      'NAS.LAN',
    ])
      expect(publicTarget(h, [PLACEHOLDER], true), h).toBe(false)
  })
})
