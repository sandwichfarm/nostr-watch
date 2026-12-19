import { afterEach, describe, expect, it, vi } from 'vitest'
import { pastelPairFromString } from './pastel'

describe('pastelPairFromString', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('is deterministic and identical with or without TextEncoder', () => {
    const hosts = ['relay.damus.io', 'ünïcödé.example', '日本.example', '🦩.example', 'a']
    const withEncoder = hosts.map(pastelPairFromString)
    vi.stubGlobal('TextEncoder', undefined)
    expect(hosts.map(pastelPairFromString)).toEqual(withEncoder)
    expect(pastelPairFromString('relay.damus.io')).toEqual(withEncoder[0])
  })
})

describe('relay tint and identicon (mockups js/core.js)', () => {
  it('seeds the tint on the full URL, as the mockup does', async () => {
    const { relayTint, relayTintColor } = await import('./pastel')
    const t = relayTint('wss://cfrelay.haorendashutest.workers.dev/')
    expect(t.h).toBe(55)
    expect(t.j.toFixed(3)).toBe('0.706')
    expect(relayTintColor('wss://cfrelay.haorendashutest.workers.dev/', 'dark')).toMatch(/^hsl\(55 /)
    expect(relayTintColor('wss://cfrelay.haorendashutest.workers.dev/', 'light')).toMatch(/^hsl\(55 /)
  })
  it('draws a mirrored, deterministic 5×5 identicon', async () => {
    const { identiconCells } = await import('./pastel')
    const cells = identiconCells('wss://nos.lol/')
    expect(identiconCells('wss://nos.lol/')).toEqual(cells)
    for (const [x, y] of cells) expect(cells).toContainEqual([4 - x, y])
    expect(cells.every(([x, y]) => x >= 0 && x < 5 && y >= 0 && y < 5)).toBe(true)
  })
})
