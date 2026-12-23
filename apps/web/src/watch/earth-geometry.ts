import worldLines from '../../../../packages/napplets/kit/globe/world-lines.json'
import type { Geo } from './model.ts'

export const rad = Math.PI / 180
export const tau = 2 * Math.PI
export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max))
export const wrapLongitude = (n: number) => ((((n + 180) % 360) + 360) % 360) - 180

// Cartesian unit vector followed by its latitude and longitude for the flat projection.
export type Unit = [x: number, y: number, z: number, lat: number, lon: number]
export type Projected = [x: number, y: number, depth: number]

export function unit(lat: number, lon: number): Unit {
  const a = lat * rad
  const b = lon * rad
  return [Math.cos(a) * Math.sin(b), Math.sin(a), Math.cos(a) * Math.cos(b), lat, lon]
}

export function randomGenerator(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

const contours = worldLines.map((line) => line.map(([lon, lat]) => unit(lat, lon)))
const grid: Unit[][] = []
for (let lat = -75; lat <= 75; lat += 15) {
  grid.push(Array.from({ length: 181 }, (_, i) => unit(lat, -180 + i * 2)))
}
for (let lon = -180; lon < 180; lon += 15) {
  grid.push(Array.from({ length: 91 }, (_, i) => unit(-90 + i * 2, lon)))
}

// Rasterize the repository's geographic lines once. Flood the sea from known water
// locations, leaving the continent interiors available for the stipple pattern.
function stipple(document: Document): Unit[][] {
  const mask = document.createElement('canvas')
  const width = (mask.width = 2160)
  const height = (mask.height = 1080)
  const context = mask.getContext('2d', { willReadFrequently: true })
  const land: Unit[][] = [[], [], [], []]
  if (!context) return land
  context.beginPath()
  for (const line of worldLines) {
    let last = 999
    for (const [lon, lat] of line) {
      const x = (lon + 180) * 6
      const y = (90 - lat) * 6
      if (Math.abs(last - lon) > 180) context.moveTo(x, y)
      else context.lineTo(x, y)
      last = lon
    }
  }
  context.lineJoin = 'round'
  context.lineCap = 'round'
  context.lineWidth = 1.17
  context.stroke()
  const pixels = context.getImageData(0, 0, width, height).data
  const sea = new Uint8Array(width * height)
  const stack = new Uint32Array(width * height)
  let length = 0
  function visit(index: number) {
    if (!sea[index] && pixels[4 * index + 3] < 8) {
      sea[index] = 1
      stack[length++] = index
    }
  }
  for (const [lat, lon] of [
    [0, -140],
    [0, -30],
    [20, 140],
    [0, 70],
    [42, 35],
    [41, 51],
    [60, 20],
    [35, 18],
    [-60, 20],
    [85, 0],
  ]) {
    visit((90 - lat) * 6 * width + (180 + lon) * 6)
  }
  while (length) {
    const index = stack[--length]
    if (index >= width) visit(index - width)
    if (index < width * (height - 1)) visit(index + width)
    if (index % width) visit(index - 1)
    if (index % width !== width - 1) visit(index + 1)
  }
  const random = randomGenerator(70259)
  for (let lat = -84; lat < 85; lat += 0.61) {
    const step = 0.61 / Math.max(0.25, Math.cos(lat * rad))
    for (let lon = -180; lon < 180; lon += step) {
      const index = Math.floor((90 - lat) * 6) * width + Math.floor((180 + lon) * 6)
      if (!sea[index]) {
        const v = random()
        land[v < 0.21 ? 0 : v < 0.68 ? 1 : v < 0.96 ? 2 : 3].push(unit(lat, lon))
      }
    }
  }
  return land
}

/** Aggregate nearby reports at whole-degree resolution for stable visual hotspots. */
export interface Dot {
  point: Unit
  count: number
  phase: number
}

export function aggregatePoints(points: readonly Geo[]): Dot[] {
  const bins = new Map<string, { lat: number; lon: number; count: number }>()
  for (const [lat, lon] of points) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue
    const key = `${Math.round(lat)},${wrapLongitude(Math.round(lon))}`
    const value = bins.get(key)
    if (value) {
      value.lat += lat
      // Average relative to the current center so date-line bins stay near ±180°.
      value.lon += value.lon / value.count + wrapLongitude(lon - value.lon / value.count)
      value.count++
    } else bins.set(key, { lat, lon, count: 1 })
  }
  const random = randomGenerator(70891)
  return Array.from(bins.values(), ({ lat, lon, count }) => ({
    point: unit(lat / count, wrapLongitude(lon / count)),
    count,
    phase: random(),
  }))
}

export function earthGeometry(document: Document) {
  return { contours, grid, land: stipple(document) }
}

export const relaySatelliteCount = 3

/** Prefer the next visible satellite in cyclic order, excluding the previous pin. */
export function nextRelaySatellite(visible: readonly number[], previous: number): number {
  for (let offset = 1; offset <= relaySatelliteCount; offset++) {
    const index = (previous + offset) % relaySatelliteCount
    if (index !== previous && visible.includes(index)) return index
  }
  // The renderer brings this satellite into its visible foreground when its orbit is hidden.
  return (previous + 1) % relaySatelliteCount
}

/** Constrain a projected orbital pin inside a viewport without flattening its path at the corners. */
export function fitOrbitPosition(
  point: [number, number],
  bounds: { left: number; top: number; right: number; bottom: number },
  margin: number,
): [number, number] {
  const cx = (bounds.left + bounds.right) / 2
  const cy = (bounds.top + bounds.bottom) / 2
  const halfWidth = Math.max(1, (bounds.right - bounds.left) / 2 - margin)
  const halfHeight = Math.max(1, (bounds.bottom - bounds.top) / 2 - margin)
  const dx = point[0] - cx
  const dy = point[1] - cy
  const scale = Math.max(1, Math.abs(dx) / halfWidth, Math.abs(dy) / halfHeight)
  return [cx + dx / scale, cy + dy / scale]
}
