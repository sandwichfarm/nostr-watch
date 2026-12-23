import { FIBRE_EDGES, fibreRoute } from '../../../../packages/napplets/kit/globe/fibre.ts'
import { pulseAt, surfacePath, type SurfacePath } from '../../../../packages/napplets/kit/globe/model.ts'
import { rad, type Projected, type Unit } from './earth-geometry.ts'
import type { Geo } from './model.ts'
import { watchDefaults, type WatchPreferences } from './preferences.ts'

/** The shared globe uses [lon,lat] and xyz vectors. Watch also retains geographic coordinates for its map. */
function surfaceUnit(point: [number, number, number]): Unit {
  const [x, y, z] = point
  const length = Math.hypot(x, y, z) || 1
  return [x / length, y / length, z / length, Math.atan2(y, Math.hypot(x, z)) / rad, Math.atan2(x, z) / rad]
}

interface FibreTrack {
  path: SurfacePath
  points: Unit[]
}

let network: { kind: 'land' | 'sea'; points: Unit[] }[] | undefined
/** The cable network is shared by every scene and both projections. Sample only once, when Fibre is used. */
export function fibreNetwork() {
  return (network ??= FIBRE_EDGES.map((edge) => ({
    kind: edge.kind,
    points: surfacePath(edge.line).points.map(surfaceUnit),
  })))
}

/** Keep active frame routes available throughout its animation. Bound historical routes for long-running Watch sessions. */
export function createFibreRoutes(capacity = 128) {
  const history = new Map<string, FibreTrack>()
  const active = new Map<string, FibreTrack>()
  return {
    get(from: Geo, to: Geo): FibreTrack {
      const key = `${from.join(',')}|${to.join(',')}`
      const current = active.get(key)
      if (current) return current
      let route = history.get(key)
      if (route) history.delete(key)
      else {
        const path = surfacePath(fibreRoute([from[1], from[0]], [to[1], to[0]]).line)
        route = { path, points: path.points.map(surfaceUnit) }
      }
      history.set(key, route)
      if (history.size > capacity) history.delete(history.keys().next().value!)
      active.set(key, route)
      return route
    },
    clearFrame() {
      active.clear()
    },
    clear() {
      active.clear()
      history.clear()
    },
  }
}

export function fibrePulse(track: FibreTrack, phase: number) {
  const pulse = pulseAt(track.path, phase)
  return {
    head: surfaceUnit(pulse.head),
    back: pulse.back,
    count: pulse.back ? track.points.length : pulse.index + 1,
  }
}

type FibrePreferences = Pick<WatchPreferences, 'fibreFade' | 'fibreRest' | 'fibreFallback'>

function fibreDuration(rttMs: number | null, settings: FibrePreferences) {
  return rttMs !== null && Number.isFinite(rttMs) && rttMs > 0 ? rttMs : settings.fibreFallback * 1000
}

const launchDelay = (id: number) => (id % 8) * 125

function fibrePeriod(rttMs: number | null, settings: FibrePreferences) {
  return fibreDuration(rttMs, settings) + settings.fibreFade * 1000 + settings.fibreRest * 1000
}

/** An actual RTT is the duration of the entire journey. Fading and rest happen only after the return. */
export function fibreTiming(
  elapsedMs: number,
  rttMs: number | null,
  id: number,
  settings: FibrePreferences = watchDefaults,
  epochMs = 0,
) {
  const duration = fibreDuration(rttMs, settings)
  const fadeMs = settings.fibreFade * 1000
  const sinceStart = elapsedMs - launchDelay(id) - epochMs
  if (sinceStart < 0) return { progress: 0, alpha: 0, flying: false }
  const age = sinceStart % fibrePeriod(rttMs, settings)
  if (age < duration) return { progress: age / duration, alpha: 1, flying: true }
  return { progress: 1, alpha: fadeMs ? 0.6 * Math.max(0, 1 - (age - duration) / fadeMs) : 0, flying: false }
}

function sameFibrePreferences(a: FibrePreferences, b: FibrePreferences) {
  return a.fibreFade === b.fibreFade && a.fibreRest === b.fibreRest && a.fibreFallback === b.fibreFallback
}

interface FibreCycle {
  settings: FibrePreferences
  epochMs: number
  observedAt: number
  switchAt: number | null
}

/** Keep each route's current cycle continuous when a preference changes. The next cycle adopts the new durations. */
export function createFibreClock() {
  const cycles = new Map<string, FibreCycle>()
  return {
    schedule(elapsedMs: number, rttMs: number | null, id: number, settings: FibrePreferences) {
      const key = `${id}/${rttMs}`
      const cycle = cycles.get(key) ?? { settings, epochMs: 0, observedAt: elapsedMs, switchAt: null }
      if (sameFibrePreferences(cycle.settings, settings)) cycle.switchAt = null
      else {
        const start = launchDelay(id) + cycle.epochMs
        if (cycle.switchAt === null) {
          const period = fibrePeriod(rttMs, cycle.settings)
          const priorAge = cycle.observedAt - start
          cycle.switchAt = priorAge <= 0 ? start : start + (Math.floor(priorAge / period) + 1) * period
        }
        if (elapsedMs >= cycle.switchAt) {
          cycle.epochMs = cycle.switchAt - launchDelay(id)
          cycle.settings = settings
          cycle.switchAt = null
        }
      }
      cycle.observedAt = elapsedMs
      cycles.delete(key)
      cycles.set(key, cycle)
      if (cycles.size > 256) cycles.delete(cycles.keys().next().value!)
      return { settings: cycle.settings, epochMs: cycle.epochMs }
    },
    clear() {
      cycles.clear()
    },
  }
}

interface Seam {
  left: number
  right: number
}
type PathSink = Pick<CanvasRenderingContext2D, 'moveTo' | 'lineTo'>

/** Append a surface path to a canvas path, trimming at the globe's limb or splitting at the map's seam. */
export function appendFibrePath(
  sink: PathSink,
  points: readonly Unit[],
  project: (point: Unit) => Projected,
  seam?: Seam,
  count = points.length,
  endpoint?: Unit,
) {
  let previous: Projected | undefined
  const width = seam ? seam.right - seam.left : 0
  const end = Math.min(points.length, count)
  for (let i = 0; i < end + Number(!!endpoint); i++) {
    const next = project(i < end ? points[i] : endpoint!)
    const [x, y, depth] = next
    const front = depth >= 0
    if (!previous) {
      if (front) sink.moveTo(x, y)
    } else {
      const [px, py, previousDepth] = previous
      const wasFront = previousDepth >= 0
      if (seam && Math.abs(x - px) > width / 2) {
        const eastward = x < px
        const edge = eastward ? seam.right : seam.left
        const opposite = eastward ? seam.left : seam.right
        const dx = x - px + (eastward ? width : -width)
        const t = dx === 0 ? 0 : (edge - px) / dx
        const edgeY = py + (y - py) * t
        sink.lineTo(edge, edgeY)
        sink.moveTo(opposite, edgeY)
        sink.lineTo(x, y)
      } else if (front && wasFront) sink.lineTo(x, y)
      else if (front !== wasFront) {
        // Sampled cable segments are short, so linear clipping reaches the limb without a jump.
        const t = previousDepth / (previousDepth - depth)
        const hx = px + (x - px) * t
        const hy = py + (y - py) * t
        if (front) {
          sink.moveTo(hx, hy)
          sink.lineTo(x, y)
        } else sink.lineTo(hx, hy)
      }
    }
    previous = next
  }
}
