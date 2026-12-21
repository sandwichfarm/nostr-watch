// The WebGL stage the three.js loader scenes share (lazy: only a loader scene imports this, and so three.js).
// One transparent canvas filling the host, the DPR capped, a requestAnimationFrame loop that only updates uniforms
// (the GPU draws everything), a still frame under reduced motion, and a teardown that disposes the renderer, loses
// the context, stops the loop and disconnects the observer. Exercised in a real browser by
// tests/e2e/page-loader.spec.ts (jsdom has no WebGL).
import { OrthographicCamera, Scene, WebGLRenderer, type Object3D } from 'three'
import type { SceneHandle, SceneOpts } from './index'
import { uiZoom } from '../../prefs/scale'

/** seconds into the animation the first (and the still) frame shows: the scene is already busy */
export const WARM = 2.4
const MAX_DPR = 1.5

export type Built = {
  objects: Object3D[]
  /** size changed (css px): rebuild what depends on it */
  resize(w: number, h: number, dpr: number): void
  /** set the uniforms for time `t` (s) */
  tick(t: number): void
  dispose(): void
}

export function stage(
  host: HTMLElement,
  opts: SceneOpts,
  build: (w: number, h: number) => Built,
  /** the canvas resolution for a device pixel ratio (fluid draws one pixel per grid cell) */
  ratio: (dpr: number) => number = (dpr) => Math.min(MAX_DPR, dpr),
): SceneHandle {
  const canvas = host.ownerDocument.createElement('canvas')
  Object.assign(canvas.style, {
    position: 'absolute',
    inset: '0',
    width: '100%',
    height: '100%',
    display: 'block',
  })
  host.prepend(canvas)
  let renderer: WebGLRenderer
  try {
    renderer = new WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: 'low-power' })
  } catch (e) {
    canvas.remove()
    throw e // the gate falls back to the minimal mark
  }
  renderer.setClearColor(0x000000, 0)
  const scene = new Scene()
  const camera = new OrthographicCamera(0, 1, 1, 0, -1, 1) // css px, set on resize, y down
  let w = 0
  let h = 0
  let built: Built | null = null
  const started = performance.now()
  const clock = () => (opts.still ? WARM : WARM + (performance.now() - started) / 1000 / opts.speed)
  const draw = () => {
    if (!built) return
    built.tick(clock())
    renderer.render(scene, camera)
  }
  const resize = () => {
    const cw = Math.max(1, host.clientWidth)
    const ch = Math.max(1, host.clientHeight)
    const dpr = ratio((globalThis.devicePixelRatio || 1) * (typeof document === 'undefined' ? 1 : uiZoom())) // the page zoom enlarges the canvas too
    if (cw === w && ch === h) return
    w = cw
    h = ch
    renderer.setPixelRatio(dpr)
    renderer.setSize(w, h, false)
    camera.left = 0
    camera.right = w
    camera.top = 0
    camera.bottom = h
    camera.updateProjectionMatrix()
    if (built) {
      scene.remove(...built.objects)
      built.dispose()
    }
    built = build(w, h)
    built.resize(w, h, dpr)
    scene.add(...built.objects)
    draw()
  }
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null
  observer?.observe(host)
  resize()
  let frame = 0
  let stopped = false
  const loop = () => {
    if (stopped) return
    draw()
    frame = requestAnimationFrame(loop)
  }
  if (!opts.still) frame = requestAnimationFrame(loop)
  return {
    destroy() {
      if (stopped) return
      stopped = true
      cancelAnimationFrame(frame)
      observer?.disconnect()
      if (built) {
        scene.remove(...built.objects)
        built.dispose()
        built = null
      }
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
    },
    probe() {
      // render and read back in the same task (the drawing buffer is not preserved)
      draw()
      const gl = renderer.getContext()
      const W = gl.drawingBufferWidth
      const H = gl.drawingBufferHeight
      const px = new Uint8Array(W * H * 4)
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px)
      let lit = 0
      for (let i = 3; i < px.length; i += 4 * 7) if (px[i]! > 0) lit++
      return lit / (px.length / (4 * 7))
    },
  }
}
