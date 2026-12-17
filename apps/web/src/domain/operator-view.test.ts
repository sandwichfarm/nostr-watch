import { describe, expect, it } from 'vitest'
import {
  operatorIdent,
  operatorRelays,
  operatorSummary,
  softwareMix,
  type OperatorRelay,
} from './operator-view'
import { identiconCells } from './pastel'

const relay = (over: Partial<OperatorRelay> & { url: string }): OperatorRelay => ({
  state: 'online',
  cc: 'US',
  isp: 'Hetzner',
  software: { family: 'strfry' },
  rtt: { open: 100 },
  ...over,
})

describe('operator view', () => {
  it('summarises the relays an operator runs, from their own fields only', () => {
    const s = operatorSummary([
      relay({ url: 'wss://a', rtt: { open: 300 } }),
      relay({
        url: 'wss://b',
        state: 'offline',
        cc: 'de',
        software: { family: 'haven' },
        rtt: { open: 100 },
      }),
      relay({ url: 'wss://c', isp: null, software: { family: null }, rtt: { open: null } }),
      relay({ url: 'wss://d', rtt: { open: 200 } }),
    ])
    expect(s.online).toBe(3)
    expect(s.software).toEqual([
      ['strfry', 2],
      ['haven', 1],
    ])
    expect(s.countries).toEqual(['us', 'de'])
    expect(s.hosting).toEqual([
      ['Hetzner', 3],
      ['unknown', 1],
    ])
    // the mockup's median: the upper middle of [100, 200, 300] and of an even count
    expect(s.medianOpen).toBe(200)
    expect(
      operatorSummary([relay({ url: 'wss://a' }), relay({ url: 'wss://b', rtt: { open: 50 } })]).medianOpen,
    ).toBe(100)
    expect(operatorSummary([])).toEqual({
      online: 0,
      software: [],
      countries: [],
      hosting: [],
      medianOpen: null,
    })
  })

  it('picks the operator relays in snapshot order', () => {
    const all = [{ url: 'wss://a' }, { url: 'wss://b' }, { url: 'wss://c' }]
    expect(operatorRelays(all, ['wss://c', 'wss://a', 'wss://zz'])).toEqual([
      { url: 'wss://a' },
      { url: 'wss://c' },
    ])
  })

  it('mixes the top three families as shares of all relays', () => {
    const mix = softwareMix([
      ['a', 4],
      ['b', 2],
      ['c', 1],
      ['d', 1],
    ])
    expect(mix.map((m) => m.label)).toEqual(['a', 'b', 'c'])
    expect(mix.map((m) => m.pct)).toEqual([50, 25, 12.5])
    expect(softwareMix([])).toEqual([])
  })

  it('draws a pubkey identicon like the mockup: the relay cells, one of three marks by the seed', () => {
    const pk = 'f839fb6714598a7233d09dbd42af82cc9781d0faa57474f1841af90b5c930939'
    const id = operatorIdent(pk)
    expect(id.cells).toEqual(identiconCells(pk))
    // ⚡tephen is drawn in the live mark in the mockup
    expect(id.tone).toBe(1)
    expect(
      new Set(['a', 'b', 'c', 'd', 'e', 'f'].map((c) => operatorIdent(c.repeat(64)).tone)).size,
    ).toBeGreaterThan(1)
  })
})
