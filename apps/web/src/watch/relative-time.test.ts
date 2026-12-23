import { describe, expect, it } from 'vitest'
import { absoluteUtc, relativeAge } from './relative-time.ts'

describe('Watch active report age', () => {
  it('uses seconds and singular units before graduating to larger units', () => {
    expect(relativeAge(80, 100)).toBe('20 seconds ago')
    expect(relativeAge(99, 100)).toBe('1 second ago')
    expect(relativeAge(40, 100)).toBe('1 minute ago')
    expect(relativeAge(0, 120)).toBe('2 minutes ago')
    expect(relativeAge(0, 3_600)).toBe('1 hour ago')
    expect(relativeAge(0, 86_400)).toBe('1 day ago')
    expect(relativeAge(0, 2_592_000)).toBe('1 month ago')
    expect(relativeAge(0, 31_536_000)).toBe('1 year ago')
  })

  it('clamps future report timestamps caused by clock skew', () => {
    expect(relativeAge(101, 100)).toBe('just now')
    expect(relativeAge(100, 100)).toBe('just now')
  })

  it('provides an absolute UTC tooltip', () => {
    expect(absoluteUtc(Date.UTC(2026, 11, 23, 14, 30, 5) / 1000)).toBe('2026-12-23 14:30:05 UTC')
  })
})
