import type { Animation } from '../../../../packages/napplets/kit/globe/model.ts'
import {
  appendFibrePath,
  createFibreClock,
  createFibreRoutes,
  fibreNetwork,
  fibrePulse,
  fibreTiming,
} from './earth-fibre.ts'
import type { Geo } from './model.ts'
import { watchDefaults, type WatchPreferences } from './preferences.ts'
import type { EarthOptions, Frame, Marker, ReportMarker, Row } from './scene.ts'
import {
  aggregatePoints,
  clamp,
  earthGeometry,
  fitOrbitPosition,
  nextRelaySatellite,
  relaySatelliteCount,
  rad,
  randomGenerator,
  tau,
  unit,
  wrapLongitude,
  type Projected,
  type Unit,
} from './earth-geometry.ts'

const pi = Math.PI
const { sin, cos, abs } = Math

function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Watch mode requires Canvas 2D')
  return context
}

function ring(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string | CanvasGradient,
  width = 1,
  fill = false,
  start = 0,
  end = tau,
) {
  c.beginPath()
  c.arc(x, y, radius, start, end)
  if (fill) {
    c.fillStyle = color
    c.fill()
  } else {
    c.lineWidth = width
    c.strokeStyle = color
    c.stroke()
  }
}

function glow(c: CanvasRenderingContext2D, x: number, y: number, size: number, color: string, alpha = 1) {
  const gradient = c.createRadialGradient(x, y, 0, x, y, size)
  gradient.addColorStop(0, color)
  gradient.addColorStop(0.23, color + '66')
  gradient.addColorStop(1, color + '00')
  c.globalAlpha = alpha
  c.fillStyle = gradient
  c.fillRect(x - size, y - size, 2 * size, 2 * size)
  c.globalAlpha = 1
}

function stroke(c: CanvasRenderingContext2D, color: string, width: number) {
  c.strokeStyle = color
  c.lineWidth = width
  c.stroke()
}

function line(c: CanvasRenderingContext2D, ...points: [number, number][]) {
  c.beginPath()
  for (const [x, y] of points) c.lineTo(x, y)
}

function boundedText(c: CanvasRenderingContext2D, text: string, maxWidth: number) {
  // Avoid measuring arbitrarily long labels from live reports on every frame.
  const value = text.slice(0, 100)
  if (value === text && c.measureText(value).width <= maxWidth) return value
  let end = value.length
  while (end && c.measureText(value.slice(0, end) + '…').width > maxWidth) end--
  return value.slice(0, end) + '…'
}

interface Hotspot {
  x: number
  y: number
  row: Row
  width?: number
}
interface Orbit {
  index: number
  x: number
  y: number
  depth: number
  angle: number
}
interface OrbitBounds {
  top: number
  bottom: number
  left: number
  right: number
}
interface MonitorOrbit extends Orbit {
  marker: Marker
  active: boolean
  labelWidth: number
  scale: number
  centerX: number
  centerY: number
  orbitWidth: number
  orbitHeight: number
  phase: number
}
type RouteEndpoint = Geo | Orbit | null

/** Canvas renderer for the watch page. All listeners and backing buffers belong to this instance. */
export function createEarth(options: EarthOptions) {
  const { root, monitors, points, onSelect, onSatellite } = options
  const document = root.ownerDocument
  const view = document.defaultView
  function element<T extends HTMLElement>(id: string): T {
    const result = root.querySelector<T>(`#${id}`)
    if (!result) throw new Error(`Watch renderer missing #${id}`)
    return result
  }
  const canvas = element<HTMLCanvasElement>('world')
  const sky = element<HTMLCanvasElement>('sky')
  const focus = element('focus')
  const leaders = element('leaders')
  const position = element('position')
  const ratio = element('ratio')
  const surface = document.createElement('canvas')
  const c = context2d(canvas)
  const background = context2d(sky)
  const surfaceContext = context2d(surface)
  // Keep the geographic stipple and its coastlines independent of relay activity.
  const { contours, grid, land } = earthGeometry(document)
  const dots = aggregatePoints(points)
  const sensors = monitors.flatMap((monitor) =>
    monitor.geo ? [{ point: unit(...monitor.geo), tone: monitor.tone }] : [],
  )
  const defaultZooms = { globe: 1.5, map: 1 }
  const zooms = { ...defaultZooms }
  let settings = { ...watchDefaults }
  const zoomKey = 'nostr.watch.watch.zoom.'
  for (const projection of ['globe', 'map'] as const) {
    try {
      const saved = Number(view?.localStorage.getItem(zoomKey + projection))
      if (Number.isFinite(saved) && saved >= 0.66 && saved <= 1.85) zooms[projection] = saved
    } catch {
      /* Storage is optional. */
    }
  }
  let animation: Animation = 'projectile'
  const fibreRoutes = createFibreRoutes()
  const fibreClock = createFibreClock()
  let scene: Frame = {
    kind: 'overview',
    rows: [],
    chosen: null,
    monitor: null,
    accent: '#66ffd0',
    flat: false,
    versionPoints: [],
  }
  let width = 0,
    height = 0,
    canvasHeight = 0,
    topInset = 0,
    dpr = 1,
    mobile = false
  let x = 0,
    y = 0,
    radius = 0,
    baseRadius = 0,
    zoomLevel = zooms.globe
  let lon = -24,
    lat = 21,
    targetLon = lon,
    targetLat = lat
  let ca = 1,
    sa = 0,
    cb = 1,
    sb = 0
  let fibreElapsedMs = 0
  let projectilePhase = 0
  let orbitPhase = 0
  let phase = 0,
    manual = false,
    dirty = true,
    destroyed = false
  let panelEdge = 0,
    panelLeft = 0,
    panelWidth = 0
  let surfaceKey = '',
    lastPosition = ''
  let hover: Hotspot[] = [],
    satelliteTargets: Orbit[] = []
  let flight = -1,
    lastRelayFlight = -1
  let relayOrbits: Orbit[] = []
  let monitorOrbits = new Map<string, MonitorOrbit>()
  let relayBounds: OrbitBounds = { top: 0, bottom: 0, left: 0, right: 0 }
  let drag: { pointerId: number; x: number; y: number; lon: number; lat: number; moved: boolean } | null =
    null

  function measurePanel() {
    const nextLeft = focus.offsetLeft
    const nextWidth = focus.offsetWidth
    if (nextLeft !== panelLeft || nextWidth !== panelWidth) dirty = true
    panelLeft = nextLeft
    panelWidth = nextWidth
    panelEdge = panelLeft + panelWidth
  }

  function resize() {
    const newWidth = canvas.clientWidth
    // The full canvas reaches under both control bars. Projection and label coordinates
    // are still relative to the unobstructed stage, including pointer hit testing.
    const fullHeight = canvas.clientHeight
    const newHeight = canvas.parentElement?.clientHeight || fullHeight
    const offset = Math.max(0, -canvas.offsetTop)
    const newDpr = Math.min(view?.devicePixelRatio || 1, 2)
    if (
      newWidth === width &&
      newHeight === height &&
      fullHeight === canvasHeight &&
      offset === topInset &&
      newDpr === dpr
    ) {
      measurePanel()
      return
    }
    width = newWidth
    height = newHeight
    canvasHeight = fullHeight
    topInset = offset
    dpr = newDpr
    if (!width || !height) return
    mobile = width < 760
    for (const [element, context] of [
      [canvas, c],
      [sky, background],
      [surface, surfaceContext],
    ] as const) {
      element.width = Math.round(width * dpr)
      element.height = Math.round(canvasHeight * dpr)
      context.setTransform(dpr, 0, 0, dpr, 0, element === sky ? 0 : topInset * dpr)
    }
    const g = background
    const gradient = g.createRadialGradient(
      width * 0.65,
      canvasHeight * 0.5,
      canvasHeight * 0.04,
      width * 0.65,
      canvasHeight * 0.5,
      width * 0.72,
    )
    gradient.addColorStop(0, '#082426')
    gradient.addColorStop(0.55, '#051315')
    gradient.addColorStop(1, '#030a0c')
    g.fillStyle = gradient
    g.fillRect(0, 0, width, canvasHeight)
    const random = randomGenerator(2026)
    g.fillStyle = '#85c2bc'
    for (let i = 0; i < (width * canvasHeight) / 450; i++) {
      const u = random() * width,
        v = random() * canvasHeight,
        size = random() ** 5 * 1.35 + 0.3
      g.globalAlpha = (random() ** 2 * 0.7 + 0.09) * (u < 0.31 * width && !mobile ? 0.29 : 1)
      g.fillRect(u, v, size, size)
    }
    g.globalAlpha = 1
    g.lineWidth = 0.5
    g.strokeStyle = '#44847a20'
    g.beginPath()
    for (let u = (width * 0.5) % 66; u < width; u += 66) {
      g.moveTo(u, 0)
      g.lineTo(u, canvasHeight)
    }
    for (let v = (canvasHeight * 0.5) % 66; v < canvasHeight; v += 66) {
      g.moveTo(0, v)
      g.lineTo(width, v)
    }
    g.stroke()
    g.fillStyle = '#59978b44'
    for (let u = (width * 0.5) % 132; u < width; u += 132) {
      for (let v = (canvasHeight * 0.5) % 132; v < canvasHeight; v += 132) {
        g.fillRect(u - 2, v, 5, 1)
        g.fillRect(u, v - 2, 1, 5)
      }
    }
    if (!mobile) {
      const shade = g.createLinearGradient(0, 0, width * 0.5, 0)
      shade.addColorStop(0, '#030b0df2')
      shade.addColorStop(0.48, '#030b0dd6')
      shade.addColorStop(1, '#030b0d00')
      g.fillStyle = shade
      g.fillRect(0, 0, width / 2, canvasHeight)
    }
    measurePanel()
    surfaceKey = ''
    dirty = true
  }

  function project(point: Unit, altitude = 1): Projected {
    if (scene.flat) {
      const dx = wrapLongitude(point[4] - lon)
      return [x + (radius * dx) / 180, y - ((radius * (point[3] - lat)) / 180) * 1.24, 1]
    }
    const z = point[0] * sa + point[2] * ca
    const dx = point[0] * ca - point[2] * sa
    const dy = point[1] * cb - z * sb
    const dz = point[1] * sb + z * cb
    return [x + radius * dx * altitude, y - radius * dy * altitude, dz]
  }

  function pt(geo: Geo): Projected {
    return project(unit(...geo))
  }

  function landscapePath(g: CanvasRenderingContext2D, points: Unit[]) {
    let last = -Infinity
    for (const point of points) {
      const [px, py, depth] = project(point)
      if (depth < 0) {
        last = -Infinity
        continue
      }
      if (abs(px - last) > radius * 0.72) g.moveTo(px, py)
      else g.lineTo(px, py)
      last = px
    }
  }

  function drawSurface(g: CanvasRenderingContext2D) {
    g.clearRect(0, -topInset, width, canvasHeight)
    if (!scene.flat) {
      const halo = g.createRadialGradient(x, y, radius * 0.86, x, y, radius * 1.3)
      halo.addColorStop(0, '#12f9be00')
      halo.addColorStop(0.32, '#10f6ca45')
      halo.addColorStop(0.38, '#0bd6be21')
      halo.addColorStop(1, '#02c5a200')
      g.fillStyle = halo
      g.fillRect(x - 1.31 * radius, y - 1.31 * radius, 2.62 * radius, 2.62 * radius)
      ring(g, x, y, radius * 1.068, '#709e9644', 0.7)
      for (let j = 0; j < 360; j++) {
        const a = j * rad,
          d = radius * 1.066,
          len = j % 30 === 0 ? 10 : j % 5 === 0 ? 5 : 1.75
        line(g, [x + cos(a) * d, y + sin(a) * d], [x + cos(a) * (d + len), y + sin(a) * (d + len)])
        stroke(g, j % 30 ? '#72cbb477' : '#d7fcedcc', j % 5 ? 0.6 : 1)
      }
      for (const [a, b] of [
        [0.06, 0.38],
        [0.41, 0.49],
        [1.68, 2.26],
        [3.3, 3.8],
        [5.3, 5.87],
      ])
        ring(g, x, y, radius * 1.094, '#72e1c185', 1.45, false, a, b)
      for (const d of [1.01, 1.025]) ring(g, x, y, radius * d, '#4de2c633', 0.8)
      const ocean = g.createRadialGradient(x, y, 0, x, y, radius)
      ocean.addColorStop(0, '#071a1e')
      ocean.addColorStop(0.62, '#052024')
      ocean.addColorStop(0.89, '#083437')
      ocean.addColorStop(0.98, '#095756')
      ocean.addColorStop(1, '#3b998a')
      ring(g, x, y, radius, ocean, 1, true)
    } else {
      const top = y - radius * 0.62 + (lat * radius * 1.24) / 180
      g.fillStyle = '#061b20aa'
      g.fillRect(x - radius, top, radius * 2, radius * 1.24)
      g.strokeStyle = '#327266'
      g.lineWidth = 0.6
      g.strokeRect(x - radius, top, radius * 2, radius * 1.24)
    }
    g.beginPath()
    for (const l of grid) landscapePath(g, l)
    stroke(g, '#5fdac35e', 0.58)
    const scale = scene.flat ? radius / 550 : radius / 330
    const shades = ['#1b6661', '#26857c', '#41a997', '#73e2c4']
    for (let k = 0; k < land.length; k++) {
      const size = clamp(scale * (scene.flat ? 1 : 1.25) + k * 0.13, 0.7, 2.5),
        half = size / 2
      g.fillStyle = shades[k]
      for (const point of land[k]) {
        const [px, py, depth] = project(point)
        if (
          depth > 0.01 &&
          px >= -half &&
          px <= width + half &&
          py >= -topInset - half &&
          py <= canvasHeight - topInset + half
        ) {
          g.fillRect(px - half, py - half, size, size)
        }
      }
    }
    g.beginPath()
    for (const l of contours) landscapePath(g, l)
    stroke(g, '#66dabbaa', 0.74)
    if (!scene.flat) {
      const light = g.createLinearGradient(x - radius * 0.5, y - radius, x + radius * 0.55, y + radius)
      light.addColorStop(0, '#44e3ad27')
      light.addColorStop(0.42, '#11797800')
      light.addColorStop(0.79, '#05121853')
      light.addColorStop(1, '#00091188')
      ring(g, x, y, radius, light, 1, true)
      ring(g, x, y, radius, '#90ffe6', 1.12)
      ring(g, x, y, radius * 0.996, '#86ffe674', 1.5)
      ring(g, x, y, radius * 0.985, '#6affa33d', 1, false, 3.4, 5.4)
    }
    if (animation === 'fibre') drawFibreNetwork(g)
  }

  function fibreSeam() {
    return scene.flat ? { left: x - radius, right: x + radius } : undefined
  }

  function drawFibreNetwork(g: CanvasRenderingContext2D) {
    const seam = fibreSeam()
    const network = fibreNetwork()
    g.save()
    for (const kind of ['sea', 'land'] as const) {
      g.beginPath()
      for (const edge of network) if (edge.kind === kind) appendFibrePath(g, edge.points, project, seam)
      stroke(g, kind === 'sea' ? '#85c5ef78' : '#9db7cf70', mobile ? 0.65 : 0.9)
    }
    g.restore()
  }

  function sphere() {
    const key = `${animation}/${scene.flat}/${x}/${y}/${radius}/${lon}/${lat}`
    if (key !== surfaceKey) {
      drawSurface(surfaceContext)
      surfaceKey = key
    }
    c.drawImage(surface, 0, 0 - topInset, width, canvasHeight)
    c.save()
    c.globalCompositeOperation = 'lighter'
    for (const { point, count, phase: offset } of dots) {
      const [px, py, depth] = project(point)
      if (
        depth <= 0 ||
        px < -20 ||
        px > width + 20 ||
        py < -topInset - 20 ||
        py > canvasHeight - topInset + 20
      )
        continue
      const p = 0.73 + 0.27 * sin(phase * 1.5 + offset * tau)
      const d = clamp(0.65 + Math.log2(count + 1) * 0.34, 1, 3.1) * (mobile ? 0.78 : 1)
      glow(c, px, py, 3.6 * d, '#1affbc', 0.48 * p)
      ring(c, px, py, d, '#93ffda', 0, true)
      if (count > 16) ring(c, px, py, d + 2.2, '#76ffc494', 0.65)
    }
    c.restore()
    for (const { point, tone } of sensors) {
      const [px, py, depth] = project(point)
      if (depth < 0) continue
      c.save()
      c.translate(px, py)
      c.rotate(pi / 4)
      c.fillStyle = '#102727'
      c.fillRect(-3, -3, 6, 6)
      c.strokeStyle = tone
      c.lineWidth = 1.75
      c.strokeRect(-3, -3, 6, 6)
      c.restore()
    }
  }

  function routeProgress(id: number) {
    return (projectilePhase * (0.22 + 0.013 * (id % 5)) + 0.17 * id) % 1
  }

  function fibreHead(point: Projected, tone: string, active: boolean) {
    const [px, py, depth] = point
    if (depth <= 0) return
    glow(c, px, py, active ? 12 : 7, tone, 0.92)
    ring(c, px, py, active ? 2.45 : 1.75, tone, 1, true)
    ring(c, px, py, active ? 1.35 : 0.7, '#fff', 1, true)
  }

  function animateFibreRoute(
    from: Geo,
    to: Geo,
    id: number,
    active: boolean,
    tone: string,
    rtt: number | null,
  ) {
    const cycle = fibreClock.schedule(fibreElapsedMs, rtt, id, settings)
    const timing = fibreTiming(fibreElapsedMs, rtt, id, cycle.settings, cycle.epochMs)
    if (timing.alpha === 0) return
    const track = fibreRoutes.get(from, to)
    const pulse = fibrePulse(track, timing.progress)
    c.beginPath()
    appendFibrePath(c, track.points, project, fibreSeam(), pulse.count, pulse.back ? undefined : pulse.head)
    c.globalAlpha = timing.alpha
    stroke(c, tone + (active ? '44' : '20'), active ? 4 : 2.4)
    stroke(c, tone + (active ? 'ff' : 'ad'), active ? 1.55 : 0.95)
    c.globalAlpha = 1
    if (timing.flying) fibreHead(project(pulse.head), tone, active)
  }

  function surfaceRoute(from: Geo, to: Geo, id: number, active: boolean, tone: string) {
    const a = unit(...from),
      b = unit(...to)
    const theta = Math.acos(clamp(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1, 1))
    if (theta < 0.04 || theta > 3.1) return
    const d = 1 / sin(theta),
      lift = 0.052 + theta * 0.079,
      source = project(a),
      dest = project(b)
    function step(f: number): Projected {
      if (scene.flat) {
        let dx = dest[0] - source[0]
        if (abs(dx) > radius) dx -= Math.sign(dx) * radius * 2
        let px = source[0] + dx * f
        if (px > x + radius) px -= 2 * radius
        if (px < x - radius) px += 2 * radius
        return [
          px,
          source[1] + f * (dest[1] - source[1]) - sin(pi * f) * Math.min(radius * 0.23, abs(dx) * 0.36 + 13),
          1,
        ]
      }
      const p = sin(theta * (1 - f)) * d,
        q = sin(theta * f) * d,
        altitude = 1 + sin(pi * f) * lift
      const [px, py, depth] = project(
        [p * a[0] + q * b[0], p * a[1] + q * b[1], p * a[2] + q * b[2], 0, 0],
        altitude,
      )
      return [px, py, depth >= 0 || Math.hypot(px - x, py - y) > radius ? 1 : -1]
    }
    animateRoute(step, id, active, tone)
  }

  function route(
    from: RouteEndpoint,
    to: RouteEndpoint,
    id: number,
    active: boolean,
    tone: string,
    rtt: number | null,
  ) {
    if (!from || !to) return
    if (Array.isArray(from) && Array.isArray(to)) {
      if (animation === 'fibre') animateFibreRoute(from, to, id, active, tone, rtt)
      else surfaceRoute(from, to, id, active, tone)
      return
    }
    const start: Projected = Array.isArray(from) ? pt(from) : [from.x, from.y, 1]
    const end: Projected = Array.isArray(to) ? pt(to) : [to.x, to.y, 1]
    if (start[2] <= 0 || end[2] <= 0) return
    const dx = end[0] - start[0],
      dy = end[1] - start[1]
    const bend = Math.min(42, Math.hypot(dx, dy) * 0.18)
    function step(f: number): Projected {
      return [start[0] + dx * f, start[1] + dy * f - sin(pi * f) * bend, 1]
    }
    if (animation === 'fibre') animateOrbitalFibre(step, id, active, tone, rtt)
    else animateRoute(step, id, active, tone, true)
  }

  function routeArc(step: (f: number) => Projected, start: number, end: number) {
    let last = -Infinity
    c.beginPath()
    for (let i = 0; i <= 58; i++) {
      const [px, py, depth] = step(start + ((end - start) * i) / 58)
      if (depth < 0) {
        last = -Infinity
        continue
      }
      if (abs(px - last) > radius * 0.5) c.moveTo(px, py)
      else c.lineTo(px, py)
      last = px
    }
  }

  function animateOrbitalFibre(
    step: (f: number) => Projected,
    id: number,
    active: boolean,
    tone: string,
    rtt: number | null,
  ) {
    const cycle = fibreClock.schedule(fibreElapsedMs, rtt, id, settings)
    const timing = fibreTiming(fibreElapsedMs, rtt, id, cycle.settings, cycle.epochMs)
    const back = timing.progress > 0.5
    const head = back ? 2 - 2 * timing.progress : 2 * timing.progress
    // Unknown locations remain orbital, including a faint dashed connection between pulses.
    routeArc(step, 0, 1)
    c.setLineDash([4, 6])
    stroke(c, tone + (active ? '55' : '25'), active ? 1.2 : 0.85)
    if (timing.alpha > 0) {
      routeArc(step, 0, back ? 1 : head)
      c.globalAlpha = timing.alpha
      stroke(c, tone + (active ? '44' : '20'), active ? 4 : 2.4)
      stroke(c, tone + (active ? 'ff' : 'ad'), active ? 1.55 : 0.95)
      c.globalAlpha = 1
    }
    c.setLineDash([])
    if (timing.flying) fibreHead(step(head), tone, active)
  }

  function animateRoute(
    step: (f: number) => Projected,
    id: number,
    active: boolean,
    tone: string,
    orbital = false,
  ) {
    const t = routeProgress(id)
    routeArc(step, 0, 1)
    if (orbital) c.setLineDash([4, 6])
    stroke(c, tone + (active ? '3e' : '16'), active ? 4.1 : 2)
    stroke(c, tone + (active ? 'ff' : '87'), active ? 1.52 : 0.86)
    if (orbital) c.setLineDash([])
    const [px, py, depth] = step(t)
    if (depth > 0) {
      routeArc(step, Math.max(0, t - 0.08), t)
      stroke(c, tone, active ? 2.4 : 1.25)
      glow(c, px, py, active ? 13 : 7, tone, 0.92)
      ring(c, px, py, active ? 2.45 : 1.75, tone, 1, true)
      ring(c, px, py, active ? 1.35 : 0.7, '#fff', 1, true)
    }
  }

  function focusMark(p: Projected, active: boolean, id: number) {
    const [u, v, depth] = p
    if (depth < 0) return
    const accent = scene.accent,
      t = (phase * 0.36 + 0.2 * id) % 1
    if (active) {
      glow(c, u, v, 40, accent, 0.54)
      ring(c, u, v, 5, accent, 0, true)
      ring(c, u, v, 10, accent, 1.5)
      c.globalAlpha = 1 - t
      ring(c, u, v, 11 + t * (scene.kind === 'init' ? 68 : 24), accent, 1.1)
      c.globalAlpha = 1
      for (let i = 0; i < 4; i++) {
        const a = (i * pi) / 2 + phase * 0.18
        ring(c, u, v, 16, accent, 2, false, a, a + 0.53)
      }
    } else {
      glow(c, u, v, 11, accent, 0.7)
      ring(c, u, v, 3, accent, 0, true)
      ring(c, u, v, 6, accent, 1)
    }
  }

  function monitorSweep() {
    const { monitor, rows, chosen, accent } = scene
    if (!monitor) return
    const source = monitorEndpoint(monitor)
    const rtt = (row: Row) => row.monitors.find((report) => report.key === monitor.key)?.ms ?? null
    if (!monitor.geo) {
      for (const [i, row] of rows.entries())
        if (row !== chosen) route(source, row.geo, 10 + i, false, monitor.tone, rtt(row))
      if (chosen) route(source, relayEndpoint(chosen), 31, true, monitor.tone, rtt(chosen))
      return
    }
    const [u, v, depth] = pt(monitor.geo)
    const extent = (mobile ? 0.46 : 0.39) * radius
    if (depth > 0) {
      c.save()
      const a = phase * 0.94 - 1.3
      c.translate(u, v)
      if (scene.flat) {
        c.beginPath()
        c.rect(x - radius - u, y - radius * 0.62 + (lat * radius * 1.24) / 180 - v, radius * 2, radius * 1.24)
        c.clip()
      }
      for (const d of [0.34, 0.67, 1]) {
        c.setLineDash([2, 4])
        ring(c, 0, 0, extent * d, accent + '72', 0.85)
      }
      c.setLineDash([])
      for (let i = 0; i < 36; i++) {
        const angle = (i * tau) / 36,
          l = extent - (i % 3 ? 3 : 6)
        line(c, [l * cos(angle), l * sin(angle)], [extent * cos(angle), extent * sin(angle)])
        stroke(c, accent + (i % 3 ? '78' : 'b4'), 1)
      }
      if (typeof c.createConicGradient === 'function') {
        const shade = c.createConicGradient(a - 1.15, 0, 0)
        shade.addColorStop(0, accent + '00')
        shade.addColorStop(0.182, accent + '4d')
        shade.addColorStop(0.184, accent + '00')
        shade.addColorStop(1, accent + '00')
        ring(c, 0, 0, extent, shade, 1, true)
      } else {
        c.beginPath()
        c.moveTo(0, 0)
        c.arc(0, 0, extent, a - 1.15, a)
        c.closePath()
        c.fillStyle = accent + '34'
        c.fill()
      }
      line(c, [0, 0], [cos(a) * extent, sin(a) * extent])
      stroke(c, accent + 'af', 1)
      c.restore()
    }
    for (const [i, row] of rows.entries())
      if (row !== chosen) route(monitor.geo, row.geo, 10 + i, false, monitor.tone, rtt(row))
    if (chosen) route(monitor.geo, relayEndpoint(chosen), 31, true, monitor.tone, rtt(chosen))
    if (depth <= 0) return
    c.save()
    c.translate(u, v)
    c.rotate(pi / 4)
    glow(c, 0, 0, 26, accent, 0.85)
    c.fillStyle = '#061d23'
    c.fillRect(-6, -6, 12, 12)
    c.strokeStyle = accent
    c.lineWidth = 2
    c.strokeRect(-6, -6, 12, 12)
    c.fillStyle = '#cfffff'
    c.fillRect(-2.5, -2.5, 5, 5)
    c.restore()
    if (!mobile && chosen?.geo) {
      c.font = '500 12px Geist Mono, monospace'
      const label = boundedText(c, monitor.name.toUpperCase(), Math.max(50, width * 0.24))
      const span = c.measureText(label).width + 18
      const dx = u > x + 80 ? -1 : 1,
        dy = v < 100 ? 1 : -1
      const sx = u + dx * 36,
        sy = v + dy * 54
      line(c, [u + dx * 9, v + dy * 9], [u + dx * 28, sy], [sx, sy])
      stroke(c, accent, 1)
      const left = dx < 0 ? sx - span : sx
      c.fillStyle = accent
      c.fillRect(left, sy - 12, span, 24)
      c.fillStyle = '#061b22'
      c.textBaseline = 'middle'
      c.fillText(label, left + 9, sy)
      return { left, right: left + span, y: sy }
    }
  }

  function sweepCenter(): [number, number] {
    const geo = scene.monitor?.geo
    if (!geo) return [scene.chosen?.geo?.[1] ?? 0, scene.flat ? 0 : (scene.chosen?.geo?.[0] ?? 0)]
    if (scene.flat) return [geo[1], 0]
    if (!scene.chosen?.geo) return [geo[1], geo[0]]
    const a = unit(...geo),
      b = unit(...scene.chosen.geo)
    const sx = a[0] + b[0],
      sy = a[1] + b[1],
      sz = a[2] + b[2]
    return [Math.atan2(sx, sz) / rad, Math.atan2(sy, Math.hypot(sx, sz)) / rad]
  }

  function satelliteAt(index: number, time: number): Orbit {
    const a = time * [0.107, 0.082, 0.139][index] + (index * tau) / relaySatelliteCount - 0.16
    if (scene.flat) {
      const half = Math.min(baseRadius * (0.92 - index * 0.13), width * (mobile ? 0.39 : 0.26))
      const top = Math.max(relayBounds.top + 10, y - baseRadius * 0.62 - 36)
      return {
        index,
        x: x + half * (0.88 * sin(a) + 0.11 * sin(2 * a)),
        y: top + index * (mobile ? 12 : 17) + [5, 11, 17][index] * cos(a),
        depth: 1,
        angle: 0.12 * sin(a) + index * 0.13 - 0.13,
      }
    }
    // Different inclinations, angular speeds and orbital altitudes.
    const tilt = [-0.26, 0.47, -0.75][index],
      depth = [0.79, 0.87, 0.62][index]
    const orbit = [1.145, 1.11, 1.19][index] * radius
    const tx = orbit * cos(a),
      ty = orbit * Math.sqrt(1 - depth * depth) * sin(a)
    const px = tx * cos(tilt) - ty * sin(tilt),
      py = tx * sin(tilt) + ty * cos(tilt)
    return {
      index,
      x: x + px,
      y: y + py,
      depth: depth * sin(a) < 0 && Math.hypot(px, py) < radius ? -1 : 1,
      angle: tilt + 0.32 * cos(a),
    }
  }

  function orbitBounds(): OrbitBounds {
    const right = width - (mobile ? 19 : 76)
    return {
      top: mobile ? 18 : 24,
      bottom: height * (mobile ? 0.518 : 0.966),
      right,
      left: mobile ? 20 : Math.min(panelEdge + 29, right - 52),
    }
  }

  function reportingMarkers(row: Row, limit = Infinity): ReportMarker[] {
    return [...new Map(row.monitors.map((marker) => [marker.key, marker])).values()].slice(0, limit)
  }

  function unknownReportingMonitors() {
    const reporting = new Map<string, { marker: Marker; active: boolean }>()
    function add(marker: Marker, active: boolean) {
      if (marker.geo) return
      const previous = reporting.get(marker.key)
      reporting.set(marker.key, { marker, active: active || !!previous?.active })
    }
    if (scene.kind === 'sweep' && scene.monitor) add(scene.monitor, true)
    if (scene.kind === 'checks') {
      if (scene.chosen) for (const monitor of reportingMarkers(scene.chosen)) add(monitor, true)
      for (const row of scene.rows.slice(0, 5)) {
        if (!row.geo || row === scene.chosen) continue
        for (const monitor of reportingMarkers(row, 4)) add(monitor, false)
      }
    }
    return Array.from(reporting.values())
  }

  function prepareOrbitLayer() {
    const bounds = orbitBounds()
    relayBounds = { ...bounds }
    monitorOrbits = new Map()
    const reporting = unknownReportingMonitors()
    if (reporting.length) {
      const span = bounds.right - bounds.left
      const columns = Math.min(reporting.length, Math.max(1, Math.floor(span / (mobile ? 86 : 140))))
      const rows = Math.ceil(reporting.length / columns)
      const cellWidth = span / columns
      const cellHeight = Math.min(mobile ? 48 : 65, ((bounds.bottom - bounds.top) * 0.45) / rows)
      const scale = clamp(cellHeight / 55, 0.46, 1.05) * (mobile ? 0.82 : 1)
      for (const [index, { marker, active }] of reporting.entries()) {
        const a = orbitPhase * (0.076 + (index % 4) * 0.027) + index * 1.8
        const cx = bounds.left + ((index % columns) + 0.5) * cellWidth
        const cy = bounds.top + (Math.floor(index / columns) + 0.32) * cellHeight
        const orbitWidth = Math.max(1, Math.min(cellWidth * 0.12, 38))
        const orbitHeight = Math.max(1, Math.min(cellHeight * 0.1, 7))
        monitorOrbits.set(marker.key, {
          marker,
          active,
          index,
          scale,
          x: cx + sin(a) * orbitWidth,
          y: cy + cos(a) * orbitHeight,
          centerX: cx,
          centerY: cy,
          orbitWidth,
          orbitHeight,
          phase: a,
          depth: 1,
          angle: -0.18 + sin(a) * 0.32,
          labelWidth: Math.max(30, cellWidth * 0.72),
        })
      }
      relayBounds.top = Math.min(bounds.top + rows * cellHeight + 8, bounds.bottom - 42)
    }
    if (scene.flat && scene.kind === 'update' && scene.chosen?.geo) {
      relayOrbits = []
      flight = -1
      return
    }
    const candidates = Array.from({ length: relaySatelliteCount }, (_, index) =>
      satelliteAt(index, orbitPhase),
    )
    const { top, bottom, left, right } = relayBounds
    function visible(o: Orbit) {
      return o.depth > 0 && o.x >= left && o.x <= right && o.y >= top && o.y <= bottom
    }
    if (scene.chosen && !scene.chosen.geo) {
      if (flight === -1)
        flight = nextRelaySatellite(
          candidates.filter(visible).map((orbit) => orbit.index),
          lastRelayFlight,
        )
      // Preserve the relay's assignment as it orbits and project an obscured pin into the visible window.
      candidates[flight] = pinnedOrbit(candidates[flight])
      lastRelayFlight = flight
    } else flight = -1
    relayOrbits = candidates
      .filter(visible)
      .sort((a, b) => Number(a.index === flight) - Number(b.index === flight))
  }

  function pinnedOrbit(orbit: Orbit): Orbit {
    const [px, py] = fitOrbitPosition([orbit.x, orbit.y], relayBounds, mobile ? 24 : 36)
    return { ...orbit, x: px, y: py, depth: 1 }
  }

  function monitorEndpoint(marker: Marker): RouteEndpoint {
    return marker.geo ?? monitorOrbits.get(marker.key) ?? null
  }

  function relayEndpoint(row: Row): RouteEndpoint {
    return (
      row.geo ??
      (row.url === scene.chosen?.url ? (relayOrbits.find((orbit) => orbit.index === flight) ?? null) : null)
    )
  }

  function satelliteIcon(px: number, py: number, angle: number, selected: boolean) {
    const accent = scene.accent
    c.save()
    c.translate(px, py)
    c.rotate(angle)
    const scale = (mobile ? 0.7 : 1) * (selected ? 1.27 : 0.95)
    c.scale(scale, scale)
    const ink = selected ? accent : '#8baec1'
    c.lineWidth = 1
    c.strokeStyle = ink
    c.fillStyle = '#061419'
    c.shadowColor = '#03090e'
    c.shadowBlur = 6
    c.fillRect(-6, -6, 12, 12)
    c.strokeRect(-5, -6, 10, 12)
    c.shadowBlur = 0
    for (const side of [-1, 1]) {
      c.save()
      c.scale(side, 1)
      c.fillStyle = ink
      c.fillRect(5, -1, 5, 2)
      c.fillStyle = selected ? '#243b43' : '#123039'
      c.fillRect(9, -4, 13, 8)
      c.strokeRect(9, -4, 13, 8)
      c.fillStyle = ink
      c.globalAlpha = 0.7
      c.fillRect(13, -4, 0.8, 8)
      c.fillRect(17.5, -4, 0.8, 8)
      c.fillRect(9, 0, 13, 0.75)
      c.restore()
    }
    c.fillStyle = selected ? accent : '#e1ffff'
    c.fillRect(-3, -4, 6, 6)
    c.beginPath()
    c.arc(0, 7, 5, 0.05, pi - 0.05)
    stroke(c, ink, 1.3)
    line(c, [0, 8], [0, 13])
    stroke(c, ink, 1)
    glow(c, 0, -7, 7, selected ? accent : '#7ee3fc', 0.75)
    ring(c, 0, -7, 1.5, '#fff', 1, true)
    c.restore()
  }

  function orbitNetwork(row: Row) {
    return row.network === 'clearnet' || !row.network ? 'Location unknown' : row.network
  }

  function orbitLayer() {
    const { chosen, accent } = scene
    const { top, bottom, left, right } = relayBounds
    satelliteTargets = []
    for (const orbit of relayOrbits) {
      const { x: u, y: v, index, angle } = orbit,
        active = index === flight
      c.beginPath()
      for (let j = 25; j >= 0; j--) {
        const natural = satelliteAt(index, orbitPhase - j * 0.085)
        const past = active ? pinnedOrbit(natural) : natural
        if (past.depth > 0 && Math.hypot(past.x - u, past.y - v) < radius * 0.29) c.lineTo(past.x, past.y)
        else c.moveTo(past.x, past.y)
      }
      c.setLineDash([2, 4])
      stroke(c, active ? accent + 'ae' : '#93ccdf60', 1)
      c.setLineDash([])
      if (active) {
        glow(c, u, v, mobile ? 32 : 51, accent, 0.45)
        for (let j = 0; j < 4; j++)
          ring(
            c,
            u,
            v,
            mobile ? 24 : 35,
            accent,
            1.65,
            false,
            orbitPhase * 0.34 + (j * pi) / 2,
            orbitPhase * 0.34 + (j * pi) / 2 + 0.63,
          )
      }
      satelliteIcon(u, v, angle, active)
      satelliteTargets.push(orbit)
      if (!active || !chosen) continue
      c.font = (mobile ? '11px' : '12px') + ' Geist Mono, monospace'
      const textWidth = Math.max(32, right - left - 12)
      const tag = boundedText(
        c,
        'SAT 0' + (index + 1) + '  /  ' + orbitNetwork(chosen).toUpperCase(),
        textWidth,
      )
      const label = boundedText(c, chosen.name, textWidth)
      const tw = Math.max(c.measureText(tag).width, c.measureText(label).width) + 24
      const tx = clamp(u + (u > x ? -tw - 48 : 48), left - 10, right - tw + 8)
      const ty = clamp(v + (v > height * (mobile ? 0.25 : 0.46) ? -80 : 50), top - 6, bottom - 46)
      line(c, [u, v + (ty > v ? 20 : -20)], [u, ty + 22], [tx + (tx > u ? 0 : tw), ty + 22])
      stroke(c, accent + 'cc', 1)
      c.fillStyle = '#031216f5'
      c.fillRect(tx, ty, tw, 45)
      c.strokeStyle = accent
      c.lineWidth = 0.9
      c.strokeRect(tx, ty, tw, 45)
      c.fillStyle = accent
      c.textBaseline = 'middle'
      c.fillText(label, tx + 12, ty + 14)
      c.fillStyle = '#bfdbd8'
      c.font = (mobile ? '9px' : '10px') + ' Geist Mono, monospace'
      c.fillText(tag, tx + 12, ty + 31)
    }
  }

  function monitorOrbitLayer() {
    for (const orbit of monitorOrbits.values()) {
      const { x: u, y: v, marker, scale, angle, active } = orbit
      const { tone } = marker
      c.beginPath()
      const a = pi / 2 - orbit.phase
      c.ellipse(orbit.centerX, orbit.centerY, orbit.orbitWidth, orbit.orbitHeight, 0, a, a + 1.5)
      c.setLineDash([2, 4])
      stroke(c, tone + '88', 0.9)
      c.setLineDash([])
      // A tracking dish and a central diamond distinguish reporting monitors from relay satellites.
      c.save()
      c.translate(u, v)
      c.rotate(angle)
      c.scale(scale, scale)
      const pulse = orbitPhase * 0.55
      glow(c, 0, 0, active ? 33 : 22, tone, active ? 0.55 : 0.34)
      c.setLineDash([2, 4])
      ring(c, 0, 0, 26, tone + '88', 0.8, false, pulse, pulse + pi * 1.6)
      c.setLineDash([])
      c.strokeStyle = tone
      c.lineWidth = 1.2
      c.fillStyle = '#061419'
      for (const side of [-1, 1]) {
        c.save()
        c.scale(side, 1)
        c.fillStyle = '#153540'
        c.fillRect(7, -4, 15, 8)
        c.strokeRect(7, -4, 15, 8)
        c.fillStyle = tone
        c.fillRect(12, -4, 0.7, 8)
        c.fillRect(17, -4, 0.7, 8)
        c.fillRect(7, 0, 15, 0.7)
        c.restore()
      }
      c.save()
      c.rotate(pi / 4)
      c.fillStyle = '#061419'
      c.fillRect(-6, -6, 12, 12)
      c.strokeRect(-6, -6, 12, 12)
      c.fillStyle = tone
      c.fillRect(-2, -2, 4, 4)
      c.restore()
      line(c, [0, -6], [0, -12])
      stroke(c, tone, 1.5)
      ring(c, 0, -16, 8.5, tone, 1.7, false, 0.08, pi - 0.08)
      line(c, [0, -12], [0, -20])
      stroke(c, tone, 1)
      ring(c, 0, -20, 1.75, '#fff', 1, true)
      c.restore()
      c.font = `${mobile ? '9px' : '11px'} Geist Mono, monospace`
      const label = boundedText(c, (mobile ? 'MON · ' : 'MONITOR · ') + marker.name, orbit.labelWidth)
      const tw = c.measureText(label).width + 10
      const tx = clamp(u - tw / 2, relayBounds.left, relayBounds.right - tw)
      const ty = v + 18 * scale
      c.fillStyle = '#031216f5'
      c.fillRect(tx, ty, tw, 17)
      c.strokeStyle = tone + '99'
      c.lineWidth = 0.75
      c.strokeRect(tx, ty, tw, 17)
      c.fillStyle = tone
      c.textBaseline = 'middle'
      c.fillText(label, tx + 5, ty + 9)
    }
  }

  function labels(station: ReturnType<typeof monitorSweep>) {
    const { chosen, rows, accent } = scene
    const locations: { row: Row; geo: Geo }[] = []
    for (const row of [chosen, ...rows]) {
      const geo = row?.geo
      if (!row || !geo) continue
      if (!locations.some((p) => Math.hypot(p.geo[0] - geo[0], wrapLongitude(p.geo[1] - geo[1])) < 2))
        locations.push({ row, geo })
    }
    hover = []
    const used: [number, number][] = []
    leaders.style.opacity = '0'
    const visible: { i: number; row: Row; u: number; v: number }[] = []
    for (const [i, { row, geo }] of locations.entries()) {
      const p = pt(geo)
      if (p[2] < 0) continue
      const [u, v] = p
      if (
        (scene.flat && abs(u - x) > radius) ||
        u < 0 ||
        u > width ||
        v < 0 ||
        v > height * (mobile ? 0.536 : 1)
      )
        continue
      focusMark(p, row === chosen, i)
      hover.push({ x: u, y: v, row })
      visible.push({ i, row, u, v })
    }
    // Draw the text last so a nearby relay marker cannot obscure the active label.
    for (const { i, row, u, v } of visible) {
      const active = row === chosen
      if (active && scene.kind === 'update' && width >= 940) {
        const length = 282
        const left = clamp(u + 62, panelEdge + 18, width - length - 84),
          top = clamp(v + 46, 44, height - 191)
        if (u >= width * 0.35 && v >= 0 && v <= height) {
          leaders.style.opacity = '1'
          leaders.style.transform = `translate(${left}px, ${top}px)`
          line(c, [u + 10, v + 10], [u + 45, v + 45], [left, top])
          stroke(c, accent, 1.3)
        }
        continue
      }
      if (!chosen?.geo || i > (mobile ? 0 : 2) || (!active && scene.kind !== 'checks')) continue
      c.font = (active ? '500 13px' : '12px') + ' Geist Mono, monospace'
      const low = mobile ? 6 : Math.max(width * 0.305, panelEdge + 5),
        high = width - (mobile ? 10 : 73)
      const title = boundedText(
        c,
        row.name + (scene.kind === 'sweep' && !mobile && row.ms !== null ? ' · ' + row.ms + ' ms' : ''),
        Math.max(24, Math.min(high - low - 24, width * (mobile ? 0.72 : 0.28))),
      )
      const length = Math.ceil(c.measureText(title).width) + 22
      let direction = u < x - radius * 0.12 ? -1 : 1
      if (u + direction * (length + 42) < low) direction = 1
      if (u + direction * (length + 42) > high) direction = -1
      const tx = clamp(u + direction * 56 - (direction < 0 ? length : 0), low, high - length)
      const bottom = mobile ? height * 0.54 - 21 : height - 25
      let ty = clamp(v + (v > y ? 1 : -1) * (mobile ? 30 : 47), mobile ? 20 : 16, bottom)
      // A monitor and the active relay can occupy the same city. Keep both names readable.
      if (station && tx < station.right + 4 && tx + length > station.left - 4 && abs(ty - station.y) < 33) {
        const opposite = v + (ty < v ? 47 : -47)
        ty = opposite >= 16 && opposite <= bottom ? opposite : station.y + (station.y > bottom / 2 ? -38 : 38)
      }
      for (const q of used)
        if (abs(q[0] - tx) < length + 4 && abs(q[1] - ty) < 35)
          ty = clamp(ty + (ty + 52 > bottom ? -52 : 52), 16, bottom)
      used.push([tx, ty])
      const color = active ? accent : '#b5dbd2',
        tip = direction === 1 ? tx : tx + length
      line(c, [u + direction * 9, v + Math.sign(ty - v) * 9], [u + direction * abs(ty - v), ty], [tip, ty])
      stroke(c, color + 'c9', 1)
      c.fillStyle = active ? '#14201ff7' : '#061519e8'
      c.fillRect(tx, ty - 14, length, 28)
      c.lineWidth = 0.8
      c.strokeStyle = active ? accent : '#52897f'
      c.strokeRect(tx, ty - 14, length, 28)
      c.fillStyle = color
      c.textBaseline = 'middle'
      c.fillText(title, tx + 11, ty)
      hover.push({ x: tx + length / 2, y: ty, row, width: length })
    }
  }

  function draw(dt: number, playing: boolean, elapsedMs = dt * 1000) {
    if (destroyed || !width || !height) return
    const { chosen, flat, kind, rows, accent } = scene
    const moving = abs(wrapLongitude(targetLon - lon)) > 0.001 || abs(targetLat - lat) > 0.001
    if (!playing && !dirty && !moving) return
    if (playing) {
      phase += dt
      projectilePhase += dt * settings.projectileSpeed
      orbitPhase += dt * settings.orbitSpeed
      if (Number.isFinite(elapsedMs) && elapsedMs > 0) fibreElapsedMs += elapsedMs
    }
    const ease = 1 - Math.exp(-dt * 5.2 * settings.cameraSpeed)
    lon = moving ? wrapLongitude(lon + wrapLongitude(targetLon - lon) * ease) : wrapLongitude(targetLon)
    lat = moving ? lat + (targetLat - lat) * ease : targetLat
    if (playing && !flat && !manual && kind !== 'sweep')
      targetLon = wrapLongitude(targetLon + dt * 0.72 * settings.globeSpin)
    ca = cos(lon * rad)
    sa = sin(lon * rad)
    cb = cos(lat * rad)
    sb = sin(lat * rad)
    x = width * (mobile ? 0.5 : kind === 'update' ? 0.641 : 0.636)
    y = height * (mobile ? 0.258 : 0.488)
    const space = mobile
      ? width * 0.91
      : Math.max(30, Math.min(width - 2 * panelLeft - panelWidth - 82, width * 0.61))
    baseRadius = flat
      ? Math.min(space / 2, (height * (mobile ? 0.5 : 0.88)) / 1.24)
      : Math.min(height * (mobile ? 0.226 : 0.418), space * 0.433)
    radius = baseRadius * zoomLevel
    c.clearRect(0, -topInset, width, canvasHeight)
    c.save()
    if (kind === 'update' && chosen?.geo && flat && !mobile) {
      radius = width * 0.77 * zoomLevel
      x = width * 0.625
      y = height * 0.49
    }
    if (mobile) {
      c.beginPath()
      c.rect(0, -topInset, width, topInset + height * 0.536)
      c.clip()
    }
    prepareOrbitLayer()
    sphere()
    if (kind === 'update' && chosen?.geo && flat && !mobile) {
      const shade = c.createLinearGradient(0, 0, width * 0.5, 0)
      shade.addColorStop(0, '#030b0dfd')
      shade.addColorStop(0.4, '#030b0df4')
      shade.addColorStop(0.7, '#030b0dc9')
      shade.addColorStop(1, '#030b0d00')
      c.fillStyle = shade
      c.fillRect(0, -topInset, width * 0.5, canvasHeight)
      const [u, v] = pt(chosen.geo)
      c.setLineDash([3, 5])
      line(c, [width * 0.36, v], [width, v])
      stroke(c, accent + '8a', 0.8)
      line(c, [u, 0], [u, height])
      stroke(c, accent + '8a', 0.8)
      c.setLineDash([])
    }
    const station = kind === 'sweep' ? monitorSweep() : undefined
    if (kind === 'checks') {
      for (const [i, row] of rows.slice(0, 5).entries()) {
        if (!row.geo || row === chosen) continue
        for (const [j, monitor] of reportingMarkers(row, 4).entries())
          route(monitorEndpoint(monitor), row.geo, i * 5 + j, false, monitor.tone, monitor.ms)
      }
      if (chosen)
        for (const [i, monitor] of reportingMarkers(chosen).entries())
          route(monitorEndpoint(monitor), relayEndpoint(chosen), 22 + i, true, monitor.tone, monitor.ms)
    }
    if (kind === 'version')
      for (const geo of scene.versionPoints) {
        const [u, v, depth] = pt(geo)
        if (depth > 0) {
          glow(c, u, v, 10, accent, 0.44)
          ring(c, u, v, 2, accent, 0, true)
        }
      }
    if (kind === 'init' && chosen?.geo) {
      const [u, v, depth] = pt(chosen.geo)
      if (depth > 0) {
        const d = radius * 0.27
        for (let i = 0; i < 3; i++) {
          const t = (phase * 0.22 + i / 3) % 1
          c.globalAlpha = (1 - t) * 0.78
          ring(c, u, v, 9 + d * t, accent, 1)
          c.globalAlpha = 1
        }
        for (let i = 0; i < 4; i++) {
          const a = (i * pi) / 2
          line(c, [u + cos(a) * d * 0.7, v + sin(a) * d * 0.7], [u + cos(a) * d, v + sin(a) * d])
          stroke(c, accent, 0.85)
        }
      }
    }
    if (!mobile) {
      const shade = c.createLinearGradient(0, 0, panelEdge + 95, 0)
      shade.addColorStop(0, '#030b0dfb')
      shade.addColorStop(0.7, '#030b0df9')
      shade.addColorStop(0.82, '#030b0dbb')
      shade.addColorStop(1, '#030b0d00')
      c.fillStyle = shade
      c.fillRect(0, -topInset, panelEdge + 95, canvasHeight)
    }
    labels(station)
    orbitLayer()
    monitorOrbitLayer()
    c.restore()
    const pos =
      chosen && !chosen.geo
        ? 'SAT 0' + (flight + 1) + ' · ' + orbitNetwork(chosen)
        : flat
          ? ''
          : abs(lat).toFixed(1) +
            '°' +
            (lat < 0 ? 'S' : 'N') +
            '  ' +
            abs(lon).toFixed(1) +
            '°' +
            (lon < 0 ? 'W' : 'E')
    if (lastPosition !== pos) {
      position.textContent = pos
      lastPosition = pos
    }
    dirty = false
  }

  function setZoom(n: number, save: boolean) {
    const projection = scene.flat ? 'map' : 'globe'
    zoomLevel = zooms[projection] = clamp(n, 0.66, 1.85)
    ratio.textContent = zoomLevel.toFixed(1) + '×'
    dirty = true
    if (save) {
      try {
        view?.localStorage.setItem(zoomKey + projection, String(zoomLevel))
      } catch {
        /* Storage is optional. */
      }
    }
  }

  function frame(next: Frame, reset = true) {
    if (destroyed) return
    const switched = scene.flat !== next.flat
    if (scene.chosen?.url !== next.chosen?.url || !!scene.chosen?.geo !== !!next.chosen?.geo) flight = -1
    scene = { ...next, accent: next.kind === 'sweep' && next.monitor ? next.monitor.tone : next.accent }
    fibreRoutes.clearFrame()
    dirty = true
    measurePanel()
    const { chosen, flat, kind } = scene
    if (reset || switched) setZoom(zooms[flat ? 'map' : 'globe'], false)
    if (kind === 'overview') {
      manual = false
      targetLon = flat ? 0 : -20
      targetLat = flat ? 0 : 26
    } else if (kind === 'sweep') {
      if (reset || switched) manual = false
      if (!flat || reset || switched) [targetLon, targetLat] = sweepCenter()
    } else if (reset || switched) {
      manual = false
      targetLon = flat
        ? kind === 'update' && chosen?.geo
          ? chosen.geo[1] + 18
          : 0
        : (chosen?.geo?.[1] ?? -25)
      targetLat = flat
        ? kind === 'update' && chosen?.geo
          ? chosen.geo[0] - 12
          : 0
        : kind === 'checks'
          ? chosen?.geo
            ? clamp(chosen.geo[0] - 6, -58, 58)
            : mobile
              ? 10
              : 17
          : clamp((chosen?.geo?.[0] ?? 22) - 8, -40, 46)
    } else if (flat && kind === 'update' && chosen?.geo) {
      targetLon = chosen.geo[1] + 18
      targetLat = chosen.geo[0] - 12
    } else if (!flat && chosen?.geo) {
      targetLon = chosen.geo[1]
      targetLat = clamp(chosen.geo[0] - 6, -58, 58)
      manual = true
    }
    if (switched) {
      lat = targetLat
      lon = targetLon
    }
    if (kind !== 'update' || !chosen?.geo) leaders.style.opacity = '0'
  }

  function pointerCoordinates(event: PointerEvent): [number, number] {
    const bounds = canvas.getBoundingClientRect()
    return [
      ((event.clientX - bounds.left) * width) / (bounds.width || width),
      ((event.clientY - bounds.top) * canvasHeight) / (bounds.height || canvasHeight) - topInset,
    ]
  }

  function satelliteHit(event: PointerEvent) {
    const [u, v] = pointerCoordinates(event)
    return satelliteTargets
      .slice()
      .reverse()
      .find((o) => abs(o.x - u) < 23 && abs(o.y - v) < 18)
  }

  function monitorHit(event: PointerEvent) {
    const [u, v] = pointerCoordinates(event)
    return [...monitorOrbits.values()].find((orbit) => abs(orbit.x - u) < 24 && abs(orbit.y - v) < 27)
  }

  function hotspotHit(event: PointerEvent) {
    const [u, v] = pointerCoordinates(event)
    return hover.find((p) => abs(u - p.x) < (p.width ? p.width / 2 : 15) && abs(v - p.y) < 16)
  }

  function pointerDown(event: PointerEvent) {
    if (!event.isPrimary || event.button !== 0 || drag) return
    drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, lon, lat, moved: false }
    canvas.setPointerCapture(event.pointerId)
  }
  function pointerMove(event: PointerEvent) {
    if (!drag) {
      const satellite = satelliteHit(event)
      const monitor = satellite ? null : monitorHit(event)
      const hotspot = satellite || monitor ? null : hotspotHit(event)
      canvas.style.cursor = satellite || hotspot ? 'pointer' : 'grab'
      canvas.title = satellite
        ? 'Inspect a relay in orbit'
        : monitor
          ? `Monitor ${monitor.marker.name} · Location unknown`
          : (hotspot?.row.name ?? '')
      return
    }
    if (event.pointerId !== drag.pointerId || radius <= 0) return
    const dx = event.clientX - drag.x,
      dy = event.clientY - drag.y
    if (!drag.moved && Math.hypot(dx, dy) < 4) return
    manual = true
    drag.moved = true
    targetLon = lon = wrapLongitude(drag.lon - (dx / radius) * (scene.flat ? 180 : 66))
    targetLat = lat = scene.flat
      ? scene.kind === 'update'
        ? clamp(drag.lat + (dy / radius) * 140, -50, 60)
        : 0
      : clamp(drag.lat + (dy / radius) * 66, -73, 73)
    dirty = true
  }
  function pointerUp(event: PointerEvent) {
    if (drag?.pointerId !== event.pointerId) return
    const moved = drag.moved
    drag = null
    if (moved) return
    const satellite = satelliteHit(event)
    if (satellite) onSatellite(satellite.index)
    else if (!monitorHit(event)) {
      const hit = hotspotHit(event)
      if (hit) onSelect(hit.row)
    }
  }
  function pointerCancel(event: PointerEvent) {
    if (drag?.pointerId === event.pointerId) drag = null
  }
  function wheel(event: WheelEvent) {
    event.preventDefault()
    setZoom(zoomLevel * Math.exp((-event.deltaY * 0.001 * settings.zoomStep) / watchDefaults.zoomStep), true)
  }
  function home() {
    frame(scene, true)
  }

  canvas.addEventListener('pointerdown', pointerDown)
  canvas.addEventListener('pointermove', pointerMove)
  canvas.addEventListener('pointerup', pointerUp)
  canvas.addEventListener('pointercancel', pointerCancel)
  canvas.addEventListener('lostpointercapture', pointerCancel)
  canvas.addEventListener('wheel', wheel, { passive: false })
  canvas.addEventListener('dblclick', home)
  const observer = view?.ResizeObserver ? new view.ResizeObserver(resize) : null
  observer?.observe(canvas)
  observer?.observe(focus)
  view?.addEventListener('resize', resize)
  resize()
  setZoom(zoomLevel, false)

  return {
    draw,
    frame,
    configure(next: WatchPreferences) {
      if (destroyed) return
      settings = { ...next }
      dirty = true
    },
    resetZoom() {
      if (destroyed) return
      Object.assign(zooms, defaultZooms)
      try {
        for (const projection of ['globe', 'map'] as const)
          view?.localStorage.setItem(zoomKey + projection, String(zooms[projection]))
      } catch {
        /* Storage is optional. */
      }
      setZoom(zooms[scene.flat ? 'map' : 'globe'], false)
    },
    setAnimation(mode: Animation) {
      if (destroyed || mode === animation) return
      animation = mode
      dirty = true
    },
    zoom(delta: number) {
      setZoom(zoomLevel + delta, true)
    },
    prefer(index: number) {
      flight = clamp(Math.floor(index), 0, relaySatelliteCount - 1)
      lastRelayFlight = flight
      dirty = true
    },
    destroy() {
      if (destroyed) return
      destroyed = true
      observer?.disconnect()
      view?.removeEventListener('resize', resize)
      canvas.removeEventListener('pointerdown', pointerDown)
      canvas.removeEventListener('pointermove', pointerMove)
      canvas.removeEventListener('pointerup', pointerUp)
      canvas.removeEventListener('pointercancel', pointerCancel)
      canvas.removeEventListener('lostpointercapture', pointerCancel)
      canvas.removeEventListener('wheel', wheel)
      canvas.removeEventListener('dblclick', home)
      hover = []
      satelliteTargets = []
      fibreRoutes.clear()
      fibreClock.clear()
      surface.width = surface.height = 0
    },
  }
}
