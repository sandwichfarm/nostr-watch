import { describe, expect, it } from 'vitest'
import { FIBRE_EDGES } from '../../../../packages/napplets/kit/globe/fibre.ts'
import {
  appendFibrePath,
  createFibreClock,
  createFibreRoutes,
  fibreNetwork,
  fibrePulse,
  fibreTiming,
} from './earth-fibre.ts'
import { unit, type Projected, type Unit } from './earth-geometry.ts'
import type { Geo } from './model.ts'
import { watchDefaults } from './preferences.ts'

const newYork: Geo = [40.71, -74]
const london: Geo = [51.5, -0.13]
const sydney: Geo = [-33.87, 151.21]

function pathRecorder() {
  const commands: [string, number, number][] = []
  return {
    commands,
    moveTo: (x: number, y: number) => commands.push(['move', x, y]),
    lineTo: (x: number, y: number) => commands.push(['line', x, y]),
  }
}

describe('watch fibre geometry', () => {
  it('uses the entire shared network and caches its sampled geometry', () => {
    const network = fibreNetwork()
    expect(network).toHaveLength(FIBRE_EDGES.length)
    expect(network).toBe(fibreNetwork())
    expect(network.some((edge) => edge.kind === 'land')).toBe(true)
    expect(network.some((edge) => edge.kind === 'sea')).toBe(true)
    expect(network.every((edge) => edge.points.length > 1)).toBe(true)
    expect(network.every((edge) => edge.points.every((point) => point.every(Number.isFinite)))).toBe(true)
  })

  it('uses known monitor and relay coordinates in the correct order and returns over the same route', () => {
    const route = createFibreRoutes().get(newYork, london)
    expect(route.points.length).toBeGreaterThan(60)
    expect(route.points[0][3]).toBeCloseTo(newYork[0])
    expect(route.points[0][4]).toBeCloseTo(newYork[1])
    expect(route.points.at(-1)![3]).toBeCloseTo(london[0])
    expect(route.points.at(-1)![4]).toBeCloseTo(london[1])
    const outbound = fibrePulse(route, 0.25)
    const inbound = fibrePulse(route, 0.75)
    expect(outbound.back).toBe(false)
    expect(inbound.back).toBe(true)
    expect(inbound.head).toEqual(outbound.head)
    expect(outbound.count).toBeLessThan(route.points.length)
    expect(inbound.count).toBe(route.points.length)
    expect(fibrePulse(route, 0.5).head[3]).toBeCloseTo(london[0])
    expect(fibrePulse(route, 1).head[4]).toBeCloseTo(newYork[1])
  })

  it('keeps every current-frame route cached even when the bounded history evicts it', () => {
    const routes = createFibreRoutes(1)
    const a = routes.get(newYork, london)
    const b = routes.get(london, sydney)
    expect(routes.get(newYork, london)).toBe(a)
    expect(routes.get(london, sydney)).toBe(b)
    routes.clearFrame()
    expect(routes.get(london, sydney)).toBe(b)
    expect(routes.get(newYork, london)).not.toBe(a)
    routes.clear()
    expect(routes.get(london, sydney)).not.toBe(b)
  })

  it('draws cable segments across both map edges instead of connecting across the map', () => {
    const record = pathRecorder()
    const points = [unit(0, 179), unit(2, -179), unit(4, 179)]
    appendFibrePath(record, points, (p) => [p[4], p[3], 1], { left: -180, right: 180 })
    expect(record.commands).toEqual([
      ['move', 179, 0],
      ['line', 180, 1],
      ['move', -180, 1],
      ['line', -179, 2],
      ['line', -180, 3],
      ['move', 180, 3],
      ['line', 179, 4],
    ])
  })

  it('clips cables at the globe limb and omits the far side', () => {
    const record = pathRecorder()
    const points: Unit[] = [
      [0, 0, 1, 0, 0],
      [0, 0, -1, 0, 10],
      [0, 0, -1, 0, 20],
      [0, 0, 1, 0, 30],
    ]
    const project = (p: Unit): Projected => [p[4], p[3], p[2]]
    appendFibrePath(record, points, project)
    expect(record.commands).toEqual([
      ['move', 0, 0],
      ['line', 5, 0],
      ['move', 25, 0],
      ['line', 30, 0],
    ])
    const partial = pathRecorder()
    appendFibrePath(partial, points, project, undefined, 1, [0, 0, 1, 0, 2])
    expect(partial.commands).toEqual([
      ['move', 0, 0],
      ['line', 2, 0],
    ])
  })
})

describe('measured Fibre pulse timing', () => {
  it('uses the entire measured RTT for both travel directions without stretching short pings', () => {
    expect(fibreTiming(0, 20, 0)).toEqual({ progress: 0, alpha: 1, flying: true })
    expect(fibreTiming(5, 20, 0).progress).toBe(0.25)
    expect(fibreTiming(10, 20, 0).progress).toBe(0.5)
    expect(fibreTiming(15, 20, 0).progress).toBe(0.75)
    expect(fibreTiming(20, 20, 0)).toEqual({ progress: 1, alpha: 0.6, flying: false })
    expect(fibreTiming(0.25, 0.5, 0).progress).toBe(0.5)
    expect(fibreTiming(0.5, 0.5, 0).flying).toBe(false)
  })

  it('leaves a fading trace and a quiet interval after completion, then starts another true RTT', () => {
    expect(fibreTiming(620, 20, 0)).toEqual({ progress: 1, alpha: 0.3, flying: false })
    expect(fibreTiming(1220, 20, 0).alpha).toBe(0)
    expect(fibreTiming(1700, 20, 0).alpha).toBe(0)
    expect(fibreTiming(1820, 20, 0)).toEqual({ progress: 0, alpha: 1, flying: true })
    expect(fibreTiming(1830, 20, 0).progress).toBe(0.5)
  })

  it('uses a fallback only for missing or invalid measurements and staggers launches independently of RTT', () => {
    for (const bad of [null, 0, -1, NaN, Infinity]) {
      expect(fibreTiming(1200, bad, 0).progress).toBe(0.5)
      expect(fibreTiming(2400, bad, 0).flying).toBe(false)
    }
    expect(fibreTiming(249, 20, 2).alpha).toBe(0)
    expect(fibreTiming(250, 20, 2).progress).toBe(0)
    expect(fibreTiming(260, 20, 2).progress).toBe(0.5)
    expect(fibreTiming(270, 20, 2).flying).toBe(false)
  })
})

describe('Fibre preferences', () => {
  it('changes only the fade, repeat interval and missing RTT fallback', () => {
    const settings = { ...watchDefaults, fibreFade: 0.2, fibreRest: 0.3, fibreFallback: 0.5 }
    expect(fibreTiming(10, 20, 0, settings).progress).toBe(0.5)
    expect(fibreTiming(20, 20, 0, settings).flying).toBe(false)
    expect(fibreTiming(120, 20, 0, settings).alpha).toBe(0.3)
    expect(fibreTiming(220, 20, 0, settings).alpha).toBe(0)
    expect(fibreTiming(520, 20, 0, settings)).toEqual({ progress: 0, alpha: 1, flying: true })
    expect(fibreTiming(250, null, 0, settings).progress).toBe(0.5)
    const noFade = { ...settings, fibreFade: 0 }
    expect(fibreTiming(20, 20, 0, noFade).alpha).toBe(0)
    const noRest = { ...noFade, fibreRest: 0 }
    expect(fibreTiming(20, 20, 0, noRest).progress).toBe(0)
  })

  it('completes the current measured RTT cycle before adopting new preference durations', () => {
    const clock = createFibreClock()
    const settings = { ...watchDefaults, fibreFade: 0.2, fibreRest: 0.3, fibreFallback: 6 }
    function sample(elapsed: number, next: typeof settings) {
      const cycle = clock.schedule(elapsed, 20, 0, next)
      return fibreTiming(elapsed, 20, 0, cycle.settings, cycle.epochMs)
    }
    expect(sample(10, watchDefaults).progress).toBe(0.5)
    expect(sample(15, settings).progress).toBe(0.75)
    expect(sample(20, settings).flying).toBe(false)
    expect(sample(620, settings).alpha).toBe(0.3)
    expect(sample(1820, settings).progress).toBe(0)
    expect(sample(1830, settings).progress).toBe(0.5)
    expect(sample(1840, settings).flying).toBe(false)
    expect(sample(1940, settings).alpha).toBe(0.3)
  })

  it('preserves independent schedules for missing and measured RTTs', () => {
    const clock = createFibreClock()
    const settings = { ...watchDefaults, fibreFallback: 0.5, fibreRest: 0 }
    clock.schedule(10, 20, 0, watchDefaults)
    clock.schedule(10, null, 0, watchDefaults)
    clock.schedule(15, 20, 0, settings)
    clock.schedule(15, null, 0, settings)
    const measured = clock.schedule(1830, 20, 0, settings)
    const missing = clock.schedule(1830, null, 0, settings)
    expect(fibreTiming(1830, 20, 0, measured.settings, measured.epochMs).progress).toBe(0.5)
    expect(missing.settings.fibreFallback).toBe(watchDefaults.fibreFallback)
    const next = clock.schedule(4450, null, 0, settings)
    expect(fibreTiming(4450, null, 0, next.settings, next.epochMs).progress).toBe(0.5)
  })
})
