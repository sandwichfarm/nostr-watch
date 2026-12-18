import { describe, expect, it } from 'vitest'
import {
  CELL,
  H,
  HOME,
  MAX_K,
  MAX_LEVEL,
  W,
  centreOn,
  clampView,
  clusterPoints,
  coastPaths,
  inView,
  isGeo,
  kForLevel,
  levelOf,
  nearestInDirection,
  panBy,
  project,
  splitLevel,
  tally,
  viewBox,
  zoomAt,
  type MapPoint,
} from './model.ts'

const pt = (id: string, lat: number, lon: number, seen = false, kind = 'relay'): MapPoint<{ s: string }> => ({
  id,
  xy: project([lat, lon]),
  kind,
  seen,
  data: { s: id.startsWith('o') ? 'offline' : 'online' },
})

describe('projection and views', () => {
  it('projects lat/lon to the equirectangular world', () => {
    expect(project([0, 0])).toEqual([180, 90])
    expect(project([90, -180])).toEqual([0, 0])
    expect(project([-90, 180])).toEqual([360, 180])
  })
  it('accepts only finite, in-range geo pairs', () => {
    expect(isGeo([52.5, 13.4])).toBe(true)
    expect(isGeo([91, 0])).toBe(false)
    expect(isGeo([0, Number.NaN])).toBe(false)
    expect(isGeo(null)).toBe(false)
    expect(isGeo([1])).toBe(false)
  })
  it('clamps zoom and keeps the view inside the world', () => {
    expect(clampView({ cx: -50, cy: 999, k: 0.2 })).toEqual(HOME)
    expect(clampView({ cx: 0, cy: 0, k: 1000 })).toEqual({ cx: W / MAX_K / 2, cy: H / MAX_K / 2, k: MAX_K })
    expect(clampView({ cx: Number.NaN, cy: Number.NaN, k: Number.NaN })).toEqual(HOME)
  })
  it('gives the view box of a view', () => {
    expect(viewBox(HOME)).toEqual([0, 0, W, H])
    expect(viewBox({ cx: 100, cy: 50, k: 4 })).toEqual([55, 27.5, 90, 45])
  })
  it('zooms about a point, which stays put on screen', () => {
    const at: [number, number] = [90, 45]
    const v = zoomAt(HOME, 2, at)
    expect(v.k).toBe(2)
    // the anchor's fraction across the view box is unchanged
    const [x0, y0, w, h] = viewBox(v)
    expect((at[0] - x0) / w).toBeCloseTo(at[0] / W)
    expect((at[1] - y0) / h).toBeCloseTo(at[1] / H)
    expect(zoomAt(v, 0.01)).toEqual(HOME)
    expect(zoomAt(HOME, 2).k).toBe(2)
  })
  it('pans by a fraction of the view, and centres', () => {
    const v = panBy({ cx: 180, cy: 90, k: 4 }, 0.25, -0.25)
    expect(v.cx).toBeCloseTo(180 + 22.5)
    expect(v.cy).toBeCloseTo(90 - 11.25)
    expect(panBy(HOME, 1, 1)).toEqual(HOME)
    expect(centreOn([10, 10], 8)).toEqual(clampView({ cx: 10, cy: 10, k: 8 }))
  })
  it('steps levels at whole zooms and inverts them', () => {
    expect(levelOf(1)).toBe(0)
    expect(levelOf(1.5)).toBe(0)
    expect(levelOf(1.7)).toBe(1)
    expect(levelOf(4)).toBe(2)
    expect(levelOf(10_000)).toBe(MAX_LEVEL)
    expect(levelOf(0.1)).toBe(0)
    expect(kForLevel(3)).toBe(8)
    expect(kForLevel(99)).toBe(MAX_K)
    expect(levelOf(kForLevel(4))).toBe(4)
  })
  it('knows what is in view', () => {
    const v = { cx: 100, cy: 50, k: 4 }
    expect(inView(v, [100, 50])).toBe(true)
    expect(inView(v, [300, 50])).toBe(false)
    expect(inView(v, [146, 50], 2)).toBe(true)
  })
})

describe('clusterPoints', () => {
  const berlin = pt('a', 52.52, 13.4)
  const potsdam = pt('b', 52.39, 13.06, true)
  const tokyo = pt('c', 35.68, 139.69)
  it('groups nearby points at the world view and splits them as the zoom grows', () => {
    const top = clusterPoints([berlin, potsdam, tokyo], 0)
    expect(top).toHaveLength(2)
    const eu = top.find((c) => c.members.length === 2)!
    expect(eu.seen).toBe(1)
    expect(eu.splittable).toBe(true)
    expect(eu.xy[0]).toBeCloseTo((berlin.xy[0] + potsdam.xy[0]) / 2)
    const lone = top.find((c) => c.members.length === 1)!
    expect(lone.id).toBe('c')
    expect(lone.splittable).toBe(false)
    const deep = clusterPoints([berlin, potsdam, tokyo], MAX_LEVEL)
    expect(deep.map((c) => c.id).sort()).toEqual(['a', 'b', 'c'])
    expect(splitLevel(eu, 0)).toBeGreaterThan(0)
    expect(clusterPoints([berlin, potsdam], splitLevel(eu, 0))).toHaveLength(2)
  })
  it('never splits points at one place, and never groups different kinds', () => {
    const twins = [pt('x', 40, -74), pt('y', 40, -74, true), pt('m', 40, -74, false, 'monitor')]
    for (let lv = 0; lv <= MAX_LEVEL; lv++) {
      const cs = clusterPoints(twins, lv)
      expect(cs).toHaveLength(2)
      const pair = cs.find((c) => c.kind === 'relay')!
      expect(pair.members).toHaveLength(2)
      expect(pair.splittable).toBe(false)
    }
    expect(splitLevel(clusterPoints(twins, 0).find((c) => c.kind === 'relay')!, 0)).toBe(MAX_LEVEL)
  })
  it('uses cells that halve per level', () => {
    // two points 6 world units apart: together at level 0 (cell 10.5), apart by level 2 (cell 2.6)
    const a: MapPoint = { id: 'a', xy: [CELL * 0.1, 1], kind: 'r', seen: false, data: null }
    const b: MapPoint = { id: 'b', xy: [CELL * 0.1 + 6, 1], kind: 'r', seen: false, data: null }
    expect(clusterPoints([a, b], 0)).toHaveLength(1)
    expect(clusterPoints([a, b], 2)).toHaveLength(2)
    expect(clusterPoints([a, b], -3)).toHaveLength(1)
    // a wider base cell (a narrow panel) keeps them together a level longer
    expect(clusterPoints([a, b], 2, CELL * 4)).toHaveLength(1)
    expect(splitLevel(clusterPoints([a, b], 0, CELL * 4)[0], 0, CELL * 4)).toBeGreaterThan(
      splitLevel(clusterPoints([a, b], 0)[0], 0),
    )
  })
  it('paints relays first, monitors on top, each by position', () => {
    const cs = clusterPoints(
      [tokyo, pt('m', 0, 0, false, 'monitor'), berlin, pt('z', 0, 0, false, 'zone')],
      MAX_LEVEL,
    )
    expect(cs.map((c) => c.id)).toEqual(['a', 'c', 'z', 'm'])
  })
  it('folds groups that would overlap across a cell edge', () => {
    // two points either side of a level-0 cell edge, 1 world unit apart
    const a: MapPoint = { id: 'a', xy: [CELL - 0.5, 5], kind: 'r', seen: false, data: null }
    const b: MapPoint = { id: 'b', xy: [CELL + 0.5, 5], kind: 'r', seen: true, data: null }
    const [g] = clusterPoints([a, b], 0)
    expect(g.members.map((m) => m.id).sort()).toEqual(['a', 'b'])
    expect(g.seen).toBe(1)
    expect(g.xy[0]).toBeCloseTo(CELL)
  })
})

describe('nearestInDirection', () => {
  const at = (id: string, x: number, y: number) => ({ id, xy: [x, y] as [number, number] })
  const cs = [at('o', 0, 0), at('r', 10, 1), at('far', 40, 0), at('d', 0, 10), at('side', 3, 30)]
  it('prefers the marker straight ahead', () => {
    expect(nearestInDirection([0, 0], 'right', cs, 'o')?.id).toBe('r')
    expect(nearestInDirection([0, 0], 'down', cs, 'o')?.id).toBe('d')
    expect(nearestInDirection([0, 0], 'left', cs, 'o')).toBeNull()
    expect(nearestInDirection([0, 40], 'up', cs)?.id).toBe('side')
  })
})

describe('tally and coast', () => {
  it('counts values in the order given, then by size', () => {
    const ms = [pt('a', 0, 0), pt('o1', 0, 0), pt('o2', 0, 0)]
    expect(tally(ms, (d) => d.s, ['online', 'stale', 'offline'])).toEqual([
      ['online', 1],
      ['offline', 2],
    ])
    expect(tally(ms, (d) => d.s)).toEqual([
      ['offline', 2],
      ['online', 1],
    ])
  })
  it('draws coast paths and breaks them at the antimeridian', () => {
    const [d] = coastPaths([
      [
        [179, 10],
        [-179, 10],
        [-178, 11],
        [Number.NaN, 0],
      ],
    ])
    expect(d).toBe('M359.00 80.00M1.00 80.00L2.00 79.00')
    expect(coastPaths([[]])).toEqual([])
  })
})
