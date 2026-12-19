import { describe, expect, it } from 'vitest'
import { DEFAULT_BG, contrast, hexToRgb, hslToHex, luminance, relayColor, relayHue } from './colors'
import { aggregateRelay, agreement, latestByMonitor, liveness, median, rttSummary, uptime } from './derive'
import * as f from './format'
import { decodeGeohash, groupOperators, groupSoftware, softwareSlug } from './group'
import { pastelPairFromString } from './pastel'
import type { Observation, Relay } from './types'

const H = 3600_000
const NOW = 1_800_000_000_000
const PK = 'a'.repeat(64)

describe('liveness', () => {
  it('classifies by age', () => {
    expect(liveness(null, NOW)).toBe('unknown')
    expect(liveness(NOW - H, NOW)).toBe('online')
    expect(liveness(NOW - 5 * H, NOW)).toBe('stale')
    expect(liveness(NOW - 30 * H, NOW)).toBe('offline')
  })
})

describe('median', () => {
  it('handles odd, even, empty and non-finite', () => {
    expect(median([3, 1, 2])).toBe(2)
    expect(median([1, 2, 3, 4])).toBe(2) // integer ms, truncated like the snapshot aggregate
    expect(median([])).toBeUndefined()
    expect(median([NaN, 5])).toBe(5)
  })
})

const obs = (monitor: string, at: number, open?: number, extra: Partial<Observation> = {}): Observation => ({
  relay: 'wss://r.example',
  monitor,
  at,
  rtt: open === undefined ? {} : { open, read: open + 10 },
  ...extra,
})

describe('observations', () => {
  const list = [
    obs('m1', NOW - 2 * H, 100),
    obs('m1', NOW - H, 120, {
      nips: [1, 11],
      software: 'strfry',
      version: '1.0',
      network: 'clearnet',
      operator: PK,
    }),
    obs('m2', NOW - H, 300, {
      nips: [1, 42],
      software: 'strfry',
      countryCode: 'DE',
      geohash: 'u33',
      requirements: ['auth'],
    }),
    obs('m3', NOW - 3 * H),
  ]
  it('keeps the newest per monitor', () => {
    expect(latestByMonitor(list).map((o) => o.at)).toEqual([NOW - H, NOW - H, NOW - 3 * H])
  })
  it('summarises RTT medians', () => {
    expect(rttSummary(latestByMonitor(list))).toEqual({ open: 210, read: 220 })
    expect(rttSummary([])).toEqual({})
  })
  it('aggregates a relay', () => {
    const r = aggregateRelay('wss://r.example', list, 8, NOW)
    expect(r).toMatchObject({
      host: 'r.example',
      liveness: 'online',
      monitorsSeen: 3,
      monitorsTotal: 8,
      nips: [1, 11, 42],
      software: 'strfry',
      countryCode: 'DE',
      operator: PK,
      requirements: ['auth'],
      network: 'clearnet',
    })
    expect(aggregateRelay('wss://x', [], 8, NOW)).toMatchObject({
      liveness: 'unknown',
      lastSeen: null,
      network: 'clearnet',
    })
  })
})

describe('agreement', () => {
  it('is 1 at the median and falls off', () => {
    expect(agreement(100, [90, 100, 110])).toBe(1)
    expect(agreement(500, [90, 100, 110])).toBe(0)
    expect(agreement(undefined, [1])).toBeUndefined()
    expect(agreement(1, [])).toBeUndefined()
  })
})

describe('uptime', () => {
  it('counts filled buckets', () => {
    expect(uptime([0, 1, 5, 9, 20], 0, 10, 10)).toBe(0.4)
    expect(uptime([], 0, 10, 0)).toBeUndefined()
    expect(uptime([], 10, 0, 5)).toBeUndefined()
  })
})

describe('colours', () => {
  it('keeps the old hue', () => {
    for (const host of ['relay.damus.io', 'nos.lol', 'relay.nostr.band', 'ünïcode.example']) {
      const pair = pastelPairFromString(host)
      expect(relayHue(host)).toBeGreaterThanOrEqual(0)
      expect(pair.dark).toMatch(/^#[0-9a-f]{6}$/)
    }
  })
  it('meets AA on both default backgrounds for 500 hosts', () => {
    for (let i = 0; i < 500; i++) {
      const host = `relay-${i}.example.com`
      for (const s of ['dark', 'light'] as const)
        expect(contrast(relayColor(host, s), DEFAULT_BG[s])).toBeGreaterThanOrEqual(4.5)
    }
  })
  it('helpers agree', () => {
    expect(hexToRgb('#fff')).toEqual([255, 255, 255])
    expect(hslToHex(0, 0, 100)).toBe('#ffffff')
    expect(luminance('#000000')).toBe(0)
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21)
  })
})

describe('grouping', () => {
  const relays = [
    { url: 'wss://a', software: 'git+https://github.com/hoytech/strfry.git', version: '1.0', operator: PK },
    { url: 'wss://b', software: 'strfry', version: '1.0', operator: PK },
    { url: 'wss://c', software: 'nostr-rs-relay', operator: 'not-a-key' },
    { url: 'wss://d' },
    { url: 'wss://e', software: '!!!' },
  ] as unknown as Relay[]
  it('slugs software', () => {
    expect(softwareSlug('git+https://github.com/hoytech/strfry.git')).toBe('hoytech-strfry')
    expect(softwareSlug('Nostr RS Relay')).toBe('nostr-rs-relay')
  })
  it('groups software and operators', () => {
    const sw = groupSoftware(relays)
    expect(sw.map((s) => s.slug)).toEqual(['hoytech-strfry', 'nostr-rs-relay', 'strfry'])
    expect(sw[0]!.versions).toEqual({ '1.0': 1 })
    const ops = groupOperators(relays, { [PK]: 'alice' })
    expect(ops).toEqual([{ pubkey: PK, name: 'alice', relays: ['wss://a', 'wss://b'] }])
  })
  it('decodes geohashes', () => {
    const p = decodeGeohash('u33dc0')!
    expect(p.lat).toBeCloseTo(52.52, 1)
    expect(p.lon).toBeCloseTo(13.4, 0)
    expect(decodeGeohash('')).toBeNull()
    expect(decodeGeohash('ai')).toBeNull()
  })
})

describe('format (adversarial)', () => {
  const evil = [
    '<script>alert(1)</script>',
    '"><img src=x onerror=alert(1)>',
    "' onmouseover='x",
    'javascript:alert(1)',
  ]
  it('text strips control and bidi characters and caps length', () => {
    expect(f.text('a\u202eb\u0000c ')).toBe('abc')
    expect(f.text('x'.repeat(300), 10)).toHaveLength(10)
    expect(f.text(5)).toBe('')
    for (const e of evil) expect(f.text(e)).toBe(e) // kept as text; never parsed as HTML
  })
  it('validators drop malformed values', () => {
    for (const e of evil) {
      expect(f.networkSlug(e)).toBe('')
      expect(f.ipv4(e)).toBe('')
      expect(f.pubkey(e)).toBe('')
    }
    expect(f.networkSlug('tor')).toBe('tor')
    expect(f.ipv4('192.168.0.1')).toBe('192.168.0.1')
    expect(f.ipv4('999.1.1.1')).toBe('')
    expect(f.pubkey(PK)).toBe(PK)
    expect(f.nips([1, '11', 'x', -1, 1.5, 11])).toEqual([1, 11])
    expect(f.nips('1')).toEqual([])
  })
  it('number and time formats', () => {
    expect(f.shortKey(PK)).toBe('aaaaaaaa…aaaa')
    expect(f.shortKey('nope')).toBe('')
    expect(f.ms(12.4)).toBe('12 ms')
    expect(f.ms(-1)).toBe('—')
    expect(f.percent(0.966)).toBe('96.6%')
    expect(f.percent(undefined)).toBe('—')
    expect(f.ago(NOW - 10_000, NOW)).toBe('just now')
    expect(f.ago(NOW - 300_000, NOW)).toBe('5m ago')
    expect(f.ago(NOW - 3 * H, NOW)).toBe('3h ago')
    expect(f.ago(NOW - 50 * H, NOW)).toBe('2d ago')
    expect(f.ago(null, NOW)).toBe('—')
  })
})
