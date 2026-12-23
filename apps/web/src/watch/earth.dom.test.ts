import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Geo } from './model.ts'
import type { Frame, Marker, Row } from './scene.ts'
import { createEarth } from './earth.ts'

// Exercise the actual projections, routes, clustering and orbit geometry without
// rasterizing the entire coastline in jsdom, which has no native Canvas 2D.
vi.mock('./earth-geometry.ts', async (importOriginal) => {
  const geo = await importOriginal<typeof import('./earth-geometry.ts')>()
  const u = geo.unit
  return {
    ...geo,
    earthGeometry: () => ({
      contours: [[u(0, -180), u(0, -80), u(0, -24), u(0, 0), u(0, 140)]],
      grid: [[u(-40, 0), u(0, 0), u(40, 0)]],
      land: [[u(21, -24), u(0, 170)], [u(24, 0)], [u(35, 40)], [u(0, -179)]],
    }),
  }
})

function canvasContext() {
  const gradient = () => ({ addColorStop() {} })
  const noop = () => {}
  return {
    setTransform: vi.fn(),
    createRadialGradient: vi.fn(gradient),
    createLinearGradient: vi.fn(gradient),
    createConicGradient: vi.fn(gradient),
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    arc: vi.fn(),
    ellipse: vi.fn(),
    fill: noop,
    stroke: noop,
    clearRect: vi.fn(),
    fillRect: noop,
    strokeRect: vi.fn(),
    drawImage: vi.fn(),
    save: noop,
    restore: noop,
    translate: vi.fn<(x: number, y: number) => void>(),
    rotate: noop,
    scale: noop,
    rect: noop,
    clip: vi.fn(),
    setLineDash: vi.fn(),
    fillText: vi.fn<(text: string, x: number, y: number) => void>(),
    measureText: (text: string) => ({ width: text.length * 7 }),
  }
}

const contexts = new Map<HTMLCanvasElement, ReturnType<typeof canvasContext>>()
const renderers: ReturnType<typeof createEarth>[] = []
const observe = vi.fn()
const disconnect = vi.fn()
const zoomKey = 'nostr.watch.watch.zoom.'
let pixelRatio = 1

beforeEach(() => {
  contexts.clear()
  window.localStorage.clear()
  pixelRatio = 1
  vi.spyOn(window, 'devicePixelRatio', 'get').mockImplementation(() => pixelRatio)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    if (!contexts.has(this)) contexts.set(this, canvasContext())
    return contexts.get(this) as unknown as CanvasRenderingContext2D
  })
  observe.mockClear()
  disconnect.mockClear()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = observe
      disconnect = disconnect
    },
  )
})

afterEach(() => {
  for (const renderer of renderers.splice(0)) renderer.destroy()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function marker(key: string, geo: Geo | null): Marker {
  return { key, name: key, geo, tone: '#73abcd' }
}

const locatedMonitor = marker('London', [30, -40])
const roamingMonitor = marker('No coordinates', null)
const anotherMonitor = marker('Unknown reporter', null)

function relay(name: string, geo: Geo | null, monitors = [locatedMonitor], network = 'clearnet'): Row {
  return { url: 'wss://' + name + '.example', name, geo, network, cc: null, ms: 42, monitors }
}

function frame(kind: Frame['kind'], chosen: Row | null = null, extra: Partial<Frame> = {}): Frame {
  return {
    kind,
    chosen,
    rows: chosen ? [chosen] : [],
    flat: false,
    accent: '#33aaff',
    monitor: null,
    versionPoints: [],
    ...extra,
  }
}

function setup(initialWidth = 1200, initialHeight = 760) {
  const root = document.createElement('main')
  root.innerHTML =
    '<canvas id="sky"></canvas><canvas id="world"></canvas><div id="focus"></div><div id="ratio"></div><div id="position"></div><div id="leaders"></div>'
  document.body.append(root)
  const canvas = root.querySelector<HTMLCanvasElement>('#world')!
  const sky = root.querySelector<HTMLCanvasElement>('#sky')!
  const focus = root.querySelector<HTMLElement>('#focus')!
  const ratio = root.querySelector<HTMLElement>('#ratio')!
  const position = root.querySelector<HTMLElement>('#position')!
  const leaders = root.querySelector<HTMLElement>('#leaders')!
  const size = { width: initialWidth, height: initialHeight, panelWidth: 250 }
  Object.defineProperties(canvas, {
    clientWidth: { get: () => size.width },
    clientHeight: { get: () => size.height },
    setPointerCapture: { value: vi.fn() },
  })
  Object.defineProperties(focus, {
    offsetLeft: { get: () => 10 },
    offsetWidth: { get: () => size.panelWidth },
  })
  vi.spyOn(canvas, 'getBoundingClientRect').mockImplementation(
    () => new DOMRect(15, 20, size.width, size.height),
  )
  const onSelect = vi.fn()
  const onSatellite = vi.fn()
  const earth = createEarth({
    root,
    points: [...Array.from({ length: 20 }, (): Geo => [21, -24]), [0, 160], [0, 0]],
    monitors: [locatedMonitor, roamingMonitor, marker('Behind globe', [0, 156])],
    onSelect,
    onSatellite,
  })
  renderers.push(earth)
  const c = contexts.get(canvas)!
  const surface = [...contexts.keys()].find(
    (item) => item !== canvas && item !== sky && !item.isConnected && item.width === canvas.width,
  )!
  return {
    earth,
    canvas,
    sky,
    surface,
    focus,
    ratio,
    position,
    leaders,
    size,
    onSelect,
    onSatellite,
    c,
    skyContext: contexts.get(sky)!,
    labels: () => c.fillText.mock.calls.map(([text]) => text),
  }
}

function pointer(
  canvas: HTMLCanvasElement,
  type: string,
  x: number,
  y: number,
  extra: { id?: number; primary?: boolean; button?: number } = {},
) {
  const bounds = canvas.getBoundingClientRect()
  const event = new MouseEvent(type, {
    bubbles: true,
    clientX: x + bounds.left,
    clientY: y + bounds.top,
    button: extra.button ?? 0,
  })
  Object.defineProperties(event, {
    pointerId: { value: extra.id ?? 1 },
    isPrimary: { value: extra.primary ?? true },
  })
  canvas.dispatchEvent(event)
}

const click = (canvas: HTMLCanvasElement, x: number, y: number) => {
  pointer(canvas, 'pointerdown', x, y)
  pointer(canvas, 'pointerup', x, y)
}

describe('watch earth renderer', () => {
  it('resizes all backing canvases at capped pixel ratio, redraws the sky, and clips the mobile viewport', () => {
    pixelRatio = 3
    const { earth, canvas, sky, surface, size, skyContext, c, focus } = setup(0, 0)
    earth.draw(1, true)
    expect(c.clearRect).not.toHaveBeenCalled()
    expect(observe.mock.calls.flat()).toEqual([canvas, focus])
    size.width = 1200
    size.height = 760
    window.dispatchEvent(new Event('resize'))
    expect([canvas, sky, surface].map((item) => [item.width, item.height])).toEqual(
      Array.from({ length: 3 }, () => [2400, 1520]),
    )
    expect(c.setTransform).toHaveBeenLastCalledWith(2, 0, 0, 2, 0, 0)
    expect(skyContext.createLinearGradient).toHaveBeenCalledTimes(1)
    earth.draw(1, false)
    expect(c.drawImage).toHaveBeenCalledWith(surface, 0, 0, 1200, 760)
    const draws = c.clearRect.mock.calls.length
    earth.draw(0, false)
    expect(c.clearRect).toHaveBeenCalledTimes(draws)
    // Layout can change even when the canvas bounds do not.
    size.panelWidth = 280
    window.dispatchEvent(new Event('resize'))
    earth.draw(0, false)
    expect(c.clearRect).toHaveBeenCalledTimes(draws + 1)
    pixelRatio = 1
    size.width = 600
    size.height = 700
    window.dispatchEvent(new Event('resize'))
    earth.frame(frame('init', relay('mobile', [21, -24])))
    earth.draw(1, true)
    expect(canvas.width).toBe(600)
    expect(c.setTransform).toHaveBeenLastCalledWith(1, 0, 0, 1, 0, 0)
    expect(c.clip).toHaveBeenCalled()
  })

  it('keeps map and globe zoom separately through scene changes, wheel interaction, reset and recreation', () => {
    localStorage.setItem(zoomKey + 'map', '0.9')
    localStorage.setItem(zoomKey + 'globe', '999')
    const { earth, canvas, ratio } = setup()
    expect(ratio.textContent).toBe('1.5×')
    earth.zoom(0.1)
    expect(ratio.textContent).toBe('1.6×')
    expect(Number(localStorage.getItem(zoomKey + 'globe'))).toBeCloseTo(1.6)
    earth.frame(frame('overview', null, { flat: true }))
    expect(ratio.textContent).toBe('0.9×')
    const wheel = new WheelEvent('wheel', { deltaY: -100, cancelable: true })
    canvas.dispatchEvent(wheel)
    expect(wheel.defaultPrevented).toBe(true)
    const mapZoom = Number(localStorage.getItem(zoomKey + 'map'))
    expect(mapZoom).toBeGreaterThan(0.9)
    canvas.dispatchEvent(new MouseEvent('dblclick'))
    expect(Number(localStorage.getItem(zoomKey + 'map'))).toBe(mapZoom)
    earth.frame(frame('init', relay('a', [5, 5])))
    expect(ratio.textContent).toBe('1.6×')
    earth.zoom(99)
    expect(Number(localStorage.getItem(zoomKey + 'globe'))).toBe(1.85)
    earth.zoom(-99)
    expect(Number(localStorage.getItem(zoomKey + 'globe'))).toBe(0.66)
    earth.destroy()
    document.body.replaceChildren()
    const recreated = setup()
    expect(recreated.ratio.textContent).toBe('0.7×')
    recreated.earth.frame(frame('overview', null, { flat: true }))
    expect(recreated.ratio.textContent).toBe(mapZoom.toFixed(1) + '×')
  })

  it('renders check routes, geographically distinct labels and monitor orbits, with selectable labels', () => {
    const { earth, canvas, c, onSelect, labels, position } = setup()
    const chosen = relay('chosen', [21, -24], [locatedMonitor, roamingMonitor])
    const other = relay('other', [29, 0], [anotherMonitor, locatedMonitor])
    const duplicate = relay('nearby', [21.1, -24.1])
    const hidden = relay('hidden', [-21, 156], [])
    earth.frame(frame('checks', chosen, { rows: [chosen, other, duplicate, hidden] }))
    earth.draw(1, false)
    expect(labels()).toContain('chosen')
    expect(labels()).toContain('other')
    expect(labels()).not.toContain('nearby')
    expect(labels()).not.toContain('hidden')
    expect(labels().some((label) => label.startsWith('MONITOR · No coordinates'))).toBe(true)
    expect(labels().some((label) => label.startsWith('MONITOR · Unknown reporter'))).toBe(true)
    expect(c.ellipse).toHaveBeenCalledTimes(2)
    expect(c.setLineDash).toHaveBeenCalledWith([4, 6])
    const [, x, y] = c.fillText.mock.calls.find(([text]) => text === 'other')!
    pointer(canvas, 'pointermove', x, y)
    expect(canvas.style.cursor).toBe('pointer')
    expect(canvas.title).toBe('other')
    click(canvas, x, y)
    expect(onSelect).toHaveBeenCalledWith(other)

    // Nonprimary/wrong-button events, cancelled gestures and drags do not select.
    pointer(canvas, 'pointerdown', x, y, { primary: false })
    pointer(canvas, 'pointerup', x, y)
    pointer(canvas, 'pointerdown', x, y, { button: 2 })
    pointer(canvas, 'pointerup', x, y)
    pointer(canvas, 'pointerdown', x, y)
    pointer(canvas, 'pointercancel', x, y)
    pointer(canvas, 'pointerup', x, y)
    const before = position.textContent
    pointer(canvas, 'pointerdown', x, y)
    pointer(canvas, 'pointermove', x + 1, y + 1)
    pointer(canvas, 'pointermove', x + 60, y + 40, { id: 2 })
    pointer(canvas, 'pointermove', x + 60, y + 40)
    pointer(canvas, 'pointerup', x + 60, y + 40)
    earth.draw(0, false)
    expect(position.textContent).not.toBe(before)
    expect(onSelect).toHaveBeenCalledTimes(1)
    pointer(canvas, 'pointermove', 0, 0)
    expect(canvas.style.cursor).toBe('grab')
    expect(canvas.title).toBe('')
  })

  it('uses the pinned satellite for unknown relay location, even when its natural orbit is hidden', () => {
    const { earth, canvas, c, onSatellite, onSelect, labels, position } = setup()
    const chosen = relay('onion', null, [locatedMonitor], 'tor')
    earth.frame(frame('checks', chosen))
    earth.prefer(1)
    earth.draw(2, true)
    expect(position.textContent).toBe('SAT 02 · tor')
    expect(labels()).toContain('onion')
    expect(labels().some((label) => label.includes('SAT 02') && label.includes('TOR'))).toBe(true)
    // The active satellite icon is drawn immediately before its identifying label.
    const labelIndex = c.fillText.mock.calls.findIndex(([label]) => label.includes('SAT 02'))
    const labelOrder = c.fillText.mock.invocationCallOrder[labelIndex]!
    const translationIndex = c.translate.mock.invocationCallOrder.findLastIndex((order) => order < labelOrder)
    const [x, y] = c.translate.mock.calls[translationIndex]!
    pointer(canvas, 'pointermove', x, y)
    expect(canvas.title).toBe('Inspect a relay in orbit')
    click(canvas, x, y)
    expect(onSatellite).toHaveBeenCalledWith(1)
    expect(onSelect).not.toHaveBeenCalled()

    earth.frame(frame('sweep', relay('unknown', null), { monitor: roamingMonitor, flat: true }))
    earth.prefer(2)
    earth.draw(1, true)
    expect(position.textContent).toBe('SAT 03 · Location unknown')
    expect(labels().some((label) => label.startsWith('MONITOR · No coordinates'))).toBe(true)
  })

  it('draws radar sweeps on both projections and handles Canvas without conic gradients', () => {
    const { earth, c, labels } = setup()
    const chosen = relay('sweep relay', [30, -20])
    const rows = [chosen, relay('other', [21, -30]), relay('unlocated', null)]
    earth.frame(frame('sweep', chosen, { monitor: locatedMonitor, rows }))
    earth.draw(1, true)
    expect(c.createConicGradient).toHaveBeenCalled()
    expect(labels()).toContain('LONDON')
    expect(labels()).toContain('sweep relay · 42 ms')
    const calls = c.createConicGradient.mock.calls.length
    Object.defineProperty(c, 'createConicGradient', { value: undefined })
    earth.frame(frame('sweep', chosen, { monitor: locatedMonitor, rows, flat: true }))
    earth.draw(1, true)
    expect(c.clip).toHaveBeenCalled()
    expect(c.setLineDash).toHaveBeenCalledWith([2, 4])
    expect(calls).toBeGreaterThan(0)
    earth.frame(frame('sweep', chosen, { monitor: null, rows, flat: true }))
    earth.draw(1, true)
    expect(labels()).toContain('sweep relay · 42 ms')
  })

  it('draws update map leaders, initialization pulses and version points with proper scene reset', () => {
    const { earth, canvas, c, leaders, labels, position } = setup()
    const long = relay('a-very-long-relay-label-' + 'long'.repeat(30), [21, -24])
    earth.frame(frame('update', long, { flat: true }))
    earth.draw(1, true)
    expect(leaders.style.opacity).toBe('1')
    expect(leaders.style.transform).toMatch(/^translate\(/)
    expect(position.textContent).toBe('')
    expect(c.setLineDash).toHaveBeenCalledWith([3, 5])
    pointer(canvas, 'pointerdown', 750, 300)
    pointer(canvas, 'pointermove', 790, 360)
    pointer(canvas, 'pointerup', 790, 360)
    earth.draw(0, false)
    expect(position.textContent).toBe('')
    earth.frame(frame('update', relay('nearby', [24, -23]), { flat: true }), false)
    earth.draw(1, false)
    expect(leaders.style.opacity).toBe('1')
    const before = c.arc.mock.calls.length
    earth.frame(frame('init', long))
    earth.draw(1, true)
    expect(c.arc.mock.calls.length).toBeGreaterThan(before + 3)
    expect(leaders.style.opacity).toBe('0')
    expect(labels().some((label) => label.endsWith('…'))).toBe(true)
    const count = c.arc.mock.calls.length
    earth.frame(
      frame('version', long, {
        versionPoints: [
          [21, -24],
          [0, 165],
        ],
      }),
    )
    earth.draw(1, false)
    expect(c.arc.mock.calls.length).toBeGreaterThan(count)
  })

  it('continues operating without storage and releases listeners, backing buffer and observer on destruction', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('Storage disabled')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Storage disabled')
    })
    const { earth, canvas, c, position, size, surface, ratio, onSelect, onSatellite } = setup()
    earth.frame(frame('overview'))
    earth.zoom(0.1)
    earth.draw(2, true)
    expect(ratio.textContent).toBe('1.6×')
    expect(position.textContent).toMatch(/°/)
    const before = c.clearRect.mock.calls.length
    earth.destroy()
    earth.destroy()
    expect(disconnect).toHaveBeenCalledTimes(1)
    expect([surface.width, surface.height]).toEqual([0, 0])
    size.width = 500
    window.dispatchEvent(new Event('resize'))
    expect(canvas.width).toBe(1200)
    const wheel = new WheelEvent('wheel', { deltaY: -100, cancelable: true })
    canvas.dispatchEvent(wheel)
    expect(wheel.defaultPrevented).toBe(false)
    click(canvas, 100, 100)
    earth.frame(frame('overview', null, { flat: true }))
    earth.draw(2, true)
    expect(c.clearRect.mock.calls.length).toBe(before)
    expect(onSelect).not.toHaveBeenCalled()
    expect(onSatellite).not.toHaveBeenCalled()
  })
})
