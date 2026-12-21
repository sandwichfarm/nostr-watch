import { describe, expect, it } from 'vitest'
import { AgreementTally, DEFAULT_FACTS, FACT_KEYS, agreementLabel, agrees, combine } from './agreement'

describe('agrees', () => {
  it('judges RTTs against the others’ median, within 60%', () => {
    expect(agrees('open', 120, [100, 90, 110])).toBe(true)
    expect(agrees('open', 300, [100, 90, 110])).toBe(false)
    expect(agrees('read', 0, [0])).toBe(true)
  })
  it('judges other facts against the others’ most common value; a tie accepts either', () => {
    expect(agrees('owner', 'a', ['a', 'a', 'b'])).toBe(true)
    expect(agrees('owner', 'b', ['a', 'a', 'b'])).toBe(false)
    expect(agrees('nips', '1,11', ['1,11', '1,2'])).toBe(true)
    expect(agrees('nips', '1,2', ['1,11', '1,2'])).toBe(true)
  })
  it('never counts a missing value as agreement: nothing to compare is undefined', () => {
    expect(agrees('owner', undefined, ['a'])).toBeUndefined()
    expect(agrees('owner', 'a', [undefined, undefined])).toBeUndefined()
    expect(agrees('open', 100, [])).toBeUndefined()
  })
})

describe('AgreementTally', () => {
  it('tallies each monitor against the rest, leaving its own value out', () => {
    const t = new AgreementTally()
    t.addRelay([
      { monitor: 'a', facts: { owner: 'x', open: 100 } },
      { monitor: 'b', facts: { owner: 'x', open: 110 } },
      { monitor: 'c', facts: { owner: 'y', open: 400, software: 'strfry' } },
    ])
    expect(t.of('a')).toEqual({ open: [0, 1], owner: [1, 1] }) // the others' median open is 255
    expect(t.of('c')).toEqual({ open: [0, 1], owner: [0, 1] }) // software: no one else reported it
    expect(t.of('nobody')).toBeUndefined()
  })
  it('adds a monitor outside the set against the set’s reports', () => {
    const t = new AgreementTally()
    t.add('out', { nips: '1,11' }, [{ nips: '1,11' }, { nips: '1,11' }])
    expect(t.of('out')).toEqual({ nips: [1, 1] })
  })
})

describe('combine', () => {
  const tallies = { open: [1, 4], owner: [10, 10], ip: [0, 10] } as const
  it('averages the chosen facts that were compared, each weighing the same', () => {
    expect(combine(tallies, ['open', 'owner'])).toBe(0.625)
    expect(combine(tallies, ['owner', 'nips'])).toBe(1) // nips was never compared: left out
    expect(combine(tallies, DEFAULT_FACTS)).toBe(0.625) // ip is off by default
    expect(combine(tallies, FACT_KEYS)).toBeCloseTo(0.4167, 3)
  })
  it('is null (—) when no chosen fact was compared, never 0 or 1', () => {
    expect(combine(tallies, [])).toBeNull()
    expect(combine(tallies, ['nips', 'bogus'])).toBeNull()
    expect(combine(undefined, DEFAULT_FACTS)).toBeNull()
    expect(agreementLabel(null)).toBe('—')
    expect(agreementLabel(0.7349)).toBe('0.73')
  })
})
