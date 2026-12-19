import { describe, expect, it } from 'vitest'
import {
  MULTIPLIER,
  SKEW_TOLERANCE_S,
  ageOf,
  clampMultiplier,
  currentUntil,
  parseFrequency,
  relayLiveness,
  verdict,
  windowOf,
} from './freshness.ts'

const NOW = 1_800_000_000

describe('parseFrequency', () => {
  it('accepts positive integer seconds, as a tag string or number', () => {
    expect(parseFrequency('3600')).toBe(3600)
    expect(parseFrequency(' 900 ')).toBe(900)
    expect(parseFrequency(86400)).toBe(86400)
  })
  it('rejects missing, invalid, zero, negative, fractional and absurd values', () => {
    for (const bad of [
      undefined,
      null,
      '',
      'abc',
      '0',
      '-60',
      '1.5',
      '3600s',
      0,
      -1,
      1.5,
      31 * 86400,
      '99999999999',
    ])
      expect(parseFrequency(bad), String(bad)).toBeNull()
  })
})

describe('clampMultiplier', () => {
  it('clamps to 1.0–2.0 in 0.05 steps and falls back on junk', () => {
    expect(clampMultiplier(1.1)).toBeCloseTo(1.1)
    expect(clampMultiplier(0.5)).toBe(1)
    expect(clampMultiplier(9)).toBe(2)
    expect(clampMultiplier(1.12)).toBeCloseTo(1.1)
    expect(clampMultiplier('1.5')).toBeCloseTo(1.5)
    expect(clampMultiplier('x')).toBe(MULTIPLIER.default)
    expect(clampMultiplier(undefined, 1.3)).toBe(1.3)
    expect(clampMultiplier(NaN)).toBe(MULTIPLIER.default)
  })
})

describe('verdict: per-monitor boundaries (frequency 3600, multiplier 1.1 → window 3960 s)', () => {
  const f = 3600
  const m = 1.1
  it('is current exactly at the frequency', () => expect(verdict(NOW - f, f, m, NOW)).toBe('current'))
  it('is current exactly at frequency × multiplier', () =>
    expect(verdict(NOW - windowOf(f, m), f, m, NOW)).toBe('current'))
  it('lapses one second past it', () => expect(verdict(NOW - windowOf(f, m) - 1, f, m, NOW)).toBe('lapsed'))
  it('uses the multiplier: 1.0 lapses just past the frequency', () =>
    expect(verdict(NOW - f - 1, f, 1, NOW)).toBe('lapsed'))
})

describe('mixed frequencies: each report is judged by its own monitor', () => {
  it('a 2 h old report is current for a 6 h monitor and lapsed for a 1 h monitor', () => {
    expect(verdict(NOW - 7200, 21600, 1.1, NOW)).toBe('current')
    expect(verdict(NOW - 7200, 3600, 1.1, NOW)).toBe('lapsed')
  })
  it('relay is online if any monitor is current, whatever the others say', () => {
    expect(
      relayLiveness(
        [
          { at: NOW - 7200, frequency: 3600 },
          { at: NOW - 7200, frequency: 21600 },
        ],
        1.1,
        NOW,
      ),
    ).toBe('online')
  })
  it('stale when no monitor is current but one missed by less than one more window; offline beyond', () => {
    expect(relayLiveness([{ at: NOW - 5000, frequency: 3600 }], 1.1, NOW)).toBe('stale')
    expect(relayLiveness([{ at: NOW - 2 * 3960, frequency: 3600 }], 1.1, NOW)).toBe('stale')
    expect(relayLiveness([{ at: NOW - 2 * 3960 - 1, frequency: 3600 }], 1.1, NOW)).toBe('offline')
  })
  it('ignores reports whose monitor has no valid frequency', () => {
    expect(relayLiveness([{ at: NOW, frequency: null }], 1.1, NOW)).toBe('offline')
    expect(relayLiveness([], 1.1, NOW)).toBe('offline')
  })
})

describe('clock skew', () => {
  it('forgives reports up to the tolerance in the future (age 0)', () => {
    expect(ageOf(NOW + SKEW_TOLERANCE_S, NOW)).toBe(0)
    expect(verdict(NOW + 60, 3600, 1.1, NOW)).toBe('current')
  })
  it('rejects reports dated beyond the tolerance', () => {
    expect(ageOf(NOW + SKEW_TOLERANCE_S + 1, NOW)).toBeNull()
    expect(verdict(NOW + 3600, 3600, 1.1, NOW)).toBe('future')
    expect(relayLiveness([{ at: NOW + 3600, frequency: 3600 }], 1.1, NOW)).toBe('offline')
  })
})

describe('currentUntil', () => {
  it('is the report time plus the monitor window', () => {
    expect(currentUntil(NOW, 3600, 1.1)).toBe(NOW + 3960)
    expect(currentUntil(NOW, 300, 2)).toBe(NOW + 600)
  })
})
