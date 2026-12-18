import { describe, expect, it } from 'vitest'
import {
  BASE_MS,
  SPEEDS,
  SPEED_KEYS,
  SPEED_MS,
  clampMs,
  factorLabel,
  rateOf,
  scaled,
  speedFactor,
} from './speed'

describe('animation speed (qol #15)', () => {
  it('five presets fastest to slowest around today’s timing, then custom', () => {
    expect(SPEED_KEYS).toEqual(['fastest', 'faster', 'normal', 'slower', 'slowest', 'custom'])
    expect(Object.values(SPEEDS)).toEqual([0.5, 0.75, 1, 1.5, 2])
    expect(speedFactor('normal')).toBe(1)
    expect(speedFactor('fastest')).toBe(0.5)
    expect(speedFactor('slowest')).toBe(2)
    expect(speedFactor('warp')).toBe(1)
    expect(speedFactor(undefined)).toBe(1)
  })
  it('custom is one block’s arrival in ms: 500 is 1×, bounded 1…cap', () => {
    expect(BASE_MS).toBe(500)
    expect(speedFactor('custom', 500)).toBe(1)
    expect(speedFactor('custom', 800)).toBe(1.6)
    expect(speedFactor('custom', 1)).toBe(0.002)
    expect(speedFactor('custom', 0)).toBe(SPEED_MS.min / BASE_MS)
    expect(speedFactor('custom', -40)).toBe(SPEED_MS.min / BASE_MS)
    expect(speedFactor('custom', 99999)).toBe(SPEED_MS.max / BASE_MS)
    expect(speedFactor('custom', 'nope')).toBe(1)
    expect(speedFactor('custom')).toBe(1)
    expect(SPEED_MS).toEqual({ min: 1, max: 1500, default: 500 })
  })
  it('clamps and rounds custom values; rejects what isn’t a number', () => {
    expect(clampMs(250.6)).toBe(251)
    expect(clampMs('300')).toBe(300)
    expect(clampMs(' ')).toBeUndefined()
    expect(clampMs(NaN)).toBeUndefined()
    expect(clampMs(null)).toBeUndefined()
    expect(clampMs(Infinity)).toBeUndefined()
  })
  it('time scale is the inverse of the multiplier; timeouts stretch with it', () => {
    expect(rateOf(2)).toBe(0.5)
    expect(rateOf(0.5)).toBe(2)
    expect(rateOf(0)).toBe(1)
    expect(rateOf(Infinity)).toBe(1)
    expect(scaled(2.5, 2)).toBe(5)
    expect(scaled(2.5, -1)).toBe(2.5)
  })
  it('labels the multiplier', () => {
    expect(factorLabel(1)).toBe('1×')
    expect(factorLabel(1.6)).toBe('1.6×')
    expect(factorLabel(0.75)).toBe('0.75×')
    expect(factorLabel(0.002)).toBe('0.002×')
    expect(factorLabel(3)).toBe('3×')
  })
})
