import { describe, expect, it } from 'vitest'
import {
  AgreementTally,
  DEFAULT_SETTINGS,
  FACT_KEYS,
  RTT_BINS,
  agreementLabel,
  agreementView,
  binOf,
  combine,
  ratioOf,
  valueAgrees,
  type ScoreSettings,
} from './agreement'

const bins = (pairs: [bin: number, n: number][]) => {
  const t = new Array<number>(RTT_BINS).fill(0)
  for (const [i, n] of pairs) t[i] = n
  return t
}
const S = (o: Partial<ScoreSettings> = {}): ScoreSettings => ({ ...DEFAULT_SETTINGS, ...o })

describe('rtt bins', () => {
  it('bins a signed deviation in percent', () => {
    expect(binOf(-100)).toBe(0)
    expect(binOf(0)).toBe(4)
    expect(binOf(20)).toBe(5)
    expect(binOf(60)).toBe(7)
    expect(binOf(500)).toBe(10)
  })
  it('counts the bins inside the chosen tolerance', () => {
    const t = bins([
      [4, 5], // ±10
      [5, 2], // +10…25
      [7, 1], // +50…75
      [0, 1], // below −75
    ])
    expect(ratioOf('open', t, S({ tolerance: '10' }))).toEqual([5, 9])
    expect(ratioOf('open', t, S({ tolerance: '25' }))).toEqual([7, 9])
    expect(ratioOf('open', t, S({ tolerance: '75' }))).toEqual([8, 9])
    expect(ratioOf('open', t, S({ tolerance: '100' }))).toEqual([9, 9])
  })
})

describe('values', () => {
  it('match the others’ most common value (ties count), or every other value', () => {
    expect(valueAgrees('a', ['a', 'a', 'b'])).toEqual([true, false])
    expect(valueAgrees('b', ['a', 'a', 'b'])).toEqual([false, false])
    expect(valueAgrees('a', ['a', 'b'])).toEqual([true, false])
    expect(valueAgrees('a', ['a', 'a'])).toEqual([true, true])
  })
  it('read the consensus the visitor chose', () => {
    expect(ratioOf('owner', [9, 10, 7], S())).toEqual([9, 10])
    expect(ratioOf('owner', [9, 10, 7], S({ consensus: 'all' }))).toEqual([7, 10])
  })
})

describe('AgreementTally', () => {
  it('tallies each monitor against the rest, leaving its own value out; absence is never compared', () => {
    const t = new AgreementTally()
    t.addRelay([
      { monitor: 'a', facts: { owner: 'x', open: 100 } },
      { monitor: 'b', facts: { owner: 'x', open: 110 } },
      { monitor: 'c', facts: { owner: 'y', open: 400, software: 'strfry' } },
    ])
    expect(t.of('a')).toEqual({ open: bins([[1, 1]]), owner: [1, 1, 0] }) // 100 vs median 255: −61%
    expect(t.of('c')).toEqual({ open: bins([[10, 1]]), owner: [0, 1, 0] }) // software: no one else reported it
    expect(t.of('nobody')).toBeUndefined()
  })
})

describe('combine', () => {
  const tallies = { owner: [10, 10, 10], nips: [1, 4, 1], ip: [0, 10, 0] }
  it('weighs each fact equally, each comparison equally, or takes the weakest fact', () => {
    expect(combine(tallies, S({ facts: ['owner', 'nips'] }))).toBe(0.625)
    expect(combine(tallies, S({ facts: ['owner', 'nips'], weigh: 'relay' }))).toBeCloseTo(11 / 14)
    expect(combine(tallies, S({ facts: ['owner', 'nips'], weigh: 'weakest' }))).toBe(0.25)
    expect(combine(tallies, S())).toBe(0.625) // ip is off by default
    expect(combine(tallies, S({ facts: FACT_KEYS }))).toBeCloseTo(0.4167, 3)
  })
  it('is null (—) when no chosen fact was compared, never 0 or 1', () => {
    expect(combine(tallies, S({ facts: [] }))).toBeNull()
    expect(combine(tallies, S({ facts: ['topics', 'bogus'] }))).toBeNull()
    expect(combine(undefined)).toBeNull()
    expect(agreementLabel(null)).toBe('—')
    expect(agreementLabel(0.7349)).toBe('0.73')
  })
})

describe('agreementView', () => {
  it('rows for facts where anyone falls short, chips for unanimous and never-compared facts', () => {
    const v = agreementView(
      { owner: [5, 5, 5], nips: [3, 4, 3], ip: [5, 5, 5] },
      [{ name: 'p', tallies: { owner: [5, 5, 5], ip: [4, 5, 4] } }],
      S(),
    )
    expect(v.rows.map((r) => r.fact)).toEqual(['nips', 'ip'])
    expect(v.rows[1]).toMatchObject({ on: false, own: [5, 5], peers: [{ name: 'p', share: 0.8 }] })
    expect(v.unanimous.map((r) => r.fact)).toEqual(['owner'])
    expect(v.none).toHaveLength(FACT_KEYS.length - 3)
  })
})
