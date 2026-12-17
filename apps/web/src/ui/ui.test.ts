import { describe, expect, it } from 'vitest'
import { sparkGeom, sparkPath, uptimeCell } from './svg'
import { hueFromString } from './colors'

describe('sparkPath', () => {
  it('is empty for no data and flat for one point', () => {
    expect(sparkPath([], 10, 10)).toBe('')
    expect(sparkPath([5], 10, 10)).toBe('M0 5 L10 5')
  })
  it('maps min to the bottom and max to the top, skipping non-finite values', () => {
    const d = sparkPath([0, NaN, 10], 10, 10, 0)
    expect(d).toBe('M0.0 10.0 L10.0 0.0')
  })
  it('handles a constant series without dividing by zero', () => {
    expect(sparkPath([3, 3], 4, 4, 0)).toBe('M0.0 4.0 L4.0 4.0')
  })
})

describe('uptimeCell', () => {
  it.each([
    [1, 'up'],
    [0.995, 'up'],
    [0.8, 'part'],
    [0.5, 'down'],
    [0, 'down'],
    [null, 'none'],
    [undefined, 'none'],
    [NaN, 'none'],
  ])('%s → %s', (v, out) => {
    expect(uptimeCell(v as number)).toBe(out)
  })
})

describe('hueFromString', () => {
  it('is deterministic and within 0..359', () => {
    const a = hueFromString('wss://relay.damus.io')
    expect(a).toBe(hueFromString('wss://relay.damus.io'))
    for (const s of ['', 'a', 'wss://nos.lol', 'x'.repeat(500)]) {
      const h = hueFromString(s)
      expect(h).toBeGreaterThanOrEqual(0)
      expect(h).toBeLessThan(360)
    }
  })
})

describe('sparkGeom', () => {
  it('matches the mockup geometry and marks the end point', () => {
    const g = sparkGeom([1, 3, 2], 160, 26)!
    expect(g.d).toBe('M1.0 24.0 L79.5 2.0 L158.0 13.0')
    expect(g.end).toEqual([158, 13])
    expect(sparkGeom([], 10, 10)).toBeNull()
    expect(sparkGeom([5], 10, 10)!.d).toBe('M1.0 8.0')
  })
})
