import { describe, expect, it } from 'vitest'
import {
  aggregatePoints,
  fitOrbitPosition,
  nextRelaySatellite,
  unit,
  wrapLongitude,
} from './earth-geometry.ts'

describe('watch geographic geometry', () => {
  it('keeps aggregated points on either side of the date line together', () => {
    const [dot] = aggregatePoints([
      [2, 179.9],
      [2, -179.9],
    ])
    expect(dot.count).toBe(2)
    expect(dot.point[3]).toBe(2)
    expect(Math.abs(dot.point[4])).toBeCloseTo(180)
  })

  it('aggregates nearby coordinates without accepting invalid points', () => {
    const dots = aggregatePoints([
      [47.2, 19.1],
      [47.1, 19.2],
      [100, 19],
      [0, NaN],
    ])
    expect(dots).toHaveLength(1)
    expect(dots[0].count).toBe(2)
    expect(dots[0].point[3]).toBeCloseTo(47.15)
    expect(dots[0].point[4]).toBeCloseTo(19.15)
  })

  it('normalizes arbitrary longitudes and maps the geographic axes to unit vectors', () => {
    expect(wrapLongitude(1081)).toBe(1)
    expect(wrapLongitude(-1081)).toBe(-1)
    const [x, y, z] = unit(0, 90)
    expect(x).toBeCloseTo(1)
    expect(y).toBeCloseTo(0)
    expect(z).toBeCloseTo(0)
  })
})

describe('watch satellite assignments', () => {
  it('cycles to another visible satellite every time a new orbital relay is selected', () => {
    const visible = [0, 1, 2]
    let last = -1
    const assignments = Array.from({ length: 5 }, () => (last = nextRelaySatellite(visible, last)))
    expect(assignments).toEqual([0, 1, 2, 0, 1])
    expect(nextRelaySatellite([0, 2], 0)).toBe(2)
  })

  it('chooses a different satellite even when only the previous pin would naturally be visible', () => {
    expect(nextRelaySatellite([1], 1)).toBe(2)
    expect(nextRelaySatellite([], 2)).toBe(0)
  })

  it('keeps projected orbital markers inside the display with room around their icon', () => {
    const bounds = { left: 500, top: 100, right: 1300, bottom: 700 }
    expect(fitOrbitPosition([900, 400], bounds, 36)).toEqual([900, 400])
    const [x, y] = fitOrbitPosition([1500, 800], bounds, 36)
    expect(x).toBeLessThanOrEqual(1264)
    expect(y).toBeLessThanOrEqual(664)
    expect((x - 900) / (y - 400)).toBeCloseTo(1.5)
  })
})
