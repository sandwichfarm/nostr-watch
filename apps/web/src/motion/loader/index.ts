// The loading graphic between pages (qol #16): a full-screen, heavily muted backdrop that shows only when the next
// page is late. It is the napplets' loader's sibling (packages/napplets/kit/loader.ts: a scene drawn from theme
// tokens, a still frame under reduced motion, deaf to the pointer, faded out and removed when done), in the site's
// brand language: fibre hairlines routed through relay nodes drawn as the 3×3 board mark, a fluid flow on the pixel
// grid, or the mark alone.
//
// This module is small and has no three.js: it is on the router's graph. A scene is fetched by dynamic import only
// when a navigation has been waiting longer than the delay, so a fast navigation, or the loader switched off,
// fetches nothing. hairlines and fluid share one lazy three.js chunk; minimal is plain DOM.

export {
  LOADER_STYLES,
  LOADER_INTENSITIES,
  INTENSITY,
  LOADER_DELAY,
  type LoaderStyle,
  type LoaderIntensity,
  type LoaderConfig,
} from './config'
import { INTENSITY, type LoaderConfig, type LoaderStyle } from './config'

export type RGB = readonly [number, number, number]
export type Palette = { primary: RGB; accent: RGB; live: RGB; bg: RGB; light: boolean }
export type SceneOpts = {
  palette: Palette
  /** 0…1, INTENSITY of the chosen level */
  alpha: number
  /** reduced motion: one still frame, no animation loop */
  still: boolean
  /** the speed preference's duration multiplier: the scene's clock runs at 1 / speed */
  speed: number
  seed: number
}
export type SceneHandle = {
  destroy(): void
  /** test builds: render a frame now and return the share of pixels it painted (0…1) */
  probe?(): number
}
export type SceneModule = { mount(host: HTMLElement, opts: SceneOpts): SceneHandle }

export const SCENES: Record<LoaderStyle, () => Promise<SceneModule>> = {
  hairlines: () => import('./loader-hairlines'),
  fluid: () => import('./loader-fluid'),
  minimal: () => import('./loader-minimal'),
}

/** Parse a computed CSS colour (rgb/rgba, or anything a 2D canvas understands) to 0…255 rgb. */
export function rgbOf(css: string, fallback: RGB, doc: Document = document): RGB {
  const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(css.trim())
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])]
  // color-mix(), oklch() and friends: let the browser resolve them through a 1×1 canvas
  const ctx = doc.createElement('canvas').getContext?.('2d', { willReadFrequently: true })
  if (!ctx || !css) return fallback
  ctx.fillStyle = `rgb(${fallback.join(',')})`
  ctx.fillStyle = css
  ctx.fillRect(0, 0, 1, 1)
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
  return [r!, g!, b!]
}

/** relative luminance, 0…1 */
export const luminance = ([r, g, b]: RGB): number => {
  const c = (v: number) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b)
}

/** The theme's and skin's colours now, read from the tokens on <html> (a probe resolves var() and color-mix()). */
export function paletteOf(doc: Document = document): Palette {
  const probe = doc.createElement('span')
  probe.hidden = true
  doc.body.append(probe)
  const read = (token: string, fallback: RGB): RGB => {
    probe.style.color = `var(${token})`
    return rgbOf(getComputedStyle(probe).color, fallback, doc)
  }
  const bg = read('--bg', [5, 9, 11])
  const palette: Palette = {
    primary: read('--primary', [57, 255, 136]),
    accent: read('--accent', [62, 232, 255]),
    live: read('--live', [62, 232, 255]),
    bg,
    light: luminance(bg) > 0.5,
  }
  probe.remove()
  return palette
}

export type LoaderNav = {
  /** no page is on screen any more (the leaving one has gone, the next is held): the loader may open from here on */
  clear(): void
  /** the next page has arrived: never mount, or fade out and remove */
  ready(): void
  /** after Astro's swap replaced <body>: put the fading loader back */
  reattach(): void
  /** remove at once (an interrupting navigation) */
  drop(): void
}

export type GateDeps = {
  doc?: Document
  config: () => LoaderConfig | null
  later?: (fn: () => void, ms: number) => unknown
  load?: (style: LoaderStyle) => Promise<SceneModule>
  palette?: (doc: Document) => Palette
  seed?: () => number
  /** test builds: expose the scene's probe on the host */
  expose?: boolean
}

const FADE_IN_MS = 220
const FADE_OUT_MS = 260
export const HOST_ATTR = 'data-nw-loader'

/**
 * One loader per navigation: armed at the click, mounted only if the page is still late after the delay AND the
 * router has said the screen is clear. The delay alone is not enough: the leaving page stays in full view until the
 * animation library is here to play its exit, and a loader opened on the clock would sit over it.
 */
export function createLoaderGate(deps: GateDeps) {
  const doc = deps.doc ?? document
  const later = deps.later ?? ((fn: () => void, ms: number) => setTimeout(fn, ms))
  const load = deps.load ?? ((s: LoaderStyle) => SCENES[s]())
  const palette = deps.palette ?? paletteOf
  const seed = deps.seed ?? (() => Math.floor(Math.random() * 2 ** 31))

  function begin({ still = false, speed = 1 }: { still?: boolean; speed?: number } = {}): LoaderNav | null {
    const cfg = deps.config()
    if (!cfg?.enabled) return null
    const sp = speed > 0 && Number.isFinite(speed) ? speed : 1
    let done = false // ready or dropped: never mount from here on
    let host: HTMLElement | null = null
    let scene: SceneHandle | null = null
    let gone = false
    const remove = () => {
      if (gone) return
      gone = true
      try {
        scene?.destroy()
      } finally {
        scene = null
        host?.remove()
      }
    }
    const fade = (el: HTMLElement, from: number, to: number, ms: number, then?: () => void) => {
      el.style.opacity = String(to)
      if (typeof el.animate !== 'function' || ms <= 0) {
        then?.()
        return
      }
      const a = el.animate([{ opacity: from }, { opacity: to }], { duration: ms, easing: 'ease-out' })
      if (then) a.onfinish = then
      return a
    }
    const show = async () => {
      if (done) return
      // Paint the small CSS mark as soon as the delay elapses. The chosen scene
      // can take another network round trip or two to arrive on a cold visit.
      const el = doc.createElement('div')
      el.setAttribute(HOST_ATTR, '')
      el.setAttribute('aria-hidden', 'true')
      el.className = 'nw-loader'
      Object.assign(el.style, {
        position: 'fixed',
        inset: '0',
        zIndex: '0',
        pointerEvents: 'none',
        overflow: 'hidden',
        opacity: '0',
      })
      doc.body.append(el)
      host = el
      const preview = fade(el, 0, 1, FADE_IN_MS * sp)
      let style = cfg.style
      let mod: SceneModule
      try {
        mod = await load(style)
      } catch {
        if (done) return
        if (style === 'minimal') return remove()
        style = 'minimal'
        mod = await load(style)
      }
      // Give the mark a chance to paint. Avoid creating and immediately losing
      // a WebGL context if the table finishes during the loader's fade-in.
      if (style !== 'minimal' && preview?.finished) await preview.finished
      if (done) return
      el.dataset.style = style
      const opts: SceneOpts = {
        palette: palette(doc),
        alpha: INTENSITY[cfg.intensity] ?? INTENSITY.medium,
        still,
        speed: sp,
        seed: seed(),
      }
      try {
        scene = mod.mount(el, opts)
      } catch {
        // no WebGL (a blocked or lost context): the minimal mark instead
        el.replaceChildren()
        el.dataset.style = 'minimal'
        el.dataset.fallback = style
        const minimal = await load('minimal')
        if (done) return
        scene = minimal.mount(el, opts)
      }
      if (deps.expose && scene.probe) (el as HTMLElement & { __probe?: () => number }).__probe = scene.probe
    }
    let due = false // the delay has passed
    let cleared = false
    const open = () => {
      if (due && cleared && !host) void show().catch(() => remove())
    }
    later(
      () => {
        due = true
        open()
      },
      Math.max(0, cfg.delayMs),
    )
    return {
      clear() {
        cleared = true
        open()
      },
      ready() {
        if (done) return
        done = true
        if (!host || gone) return
        const el = host
        const ms = FADE_OUT_MS * sp
        fade(el, Number(getComputedStyle(el).opacity), 0, ms, remove)
        later(remove, ms + 120) // whatever happens, it never outlives its fade
      },
      reattach() {
        if (host && !gone && !host.isConnected) doc.body.append(host)
      },
      drop() {
        done = true
        remove()
      },
    }
  }
  return { begin }
}
