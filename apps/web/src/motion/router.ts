// ClientRouter integration: overlapped exit/enter on Astro's same-document navigation (spike, M7.3).
//
// How true overlap works with ClientRouter (astro 7, @astrojs/runtime transitions events):
//  1. astro:before-preparation: wrap `event.loader` so the OLD <main> is frozen in place (position: fixed at
//     its rect) and its mirrored exit starts *while* the next page is being fetched.
//  2. astro:before-swap: skip the native view-transition animation (our choreography replaces it) and wrap
//     `event.swap`: after Astro's own swap, re-attach the still-animating old <main> to the new body as an
//     inert, aria-hidden ghost layer. GSAP keeps tweening the same nodes, so the exit continues.
//  3. astro:page-load: build the enter on the NEW <main> and start it once the exit has used
//     TIME.enterAfterExit of its duration, so both pages share the screen briefly (no dead frame).
// Header, nav and status bar are transition:persist + data-persist and never animate.
import {
  enterTimeline,
  exitSeconds,
  exitTimeline,
  domGeometry,
  isMirror,
  overlapOf,
  type Concept,
  type Geometry,
} from './choreo'
import type { Gsap } from './gsap'
import { EASE, TIME, type Dir } from './tokens'
import { lateralEnter, lateralExit, lateralSign } from './lateral'
import { keepRootAttrs } from './carry'

type Timeline = ReturnType<Gsap['timeline']>
export type Mode = 'full' | 'reduced' | 'off'
type NavEvent = Event & {
  direction?: string
  sourceElement?: Element
  loader?: () => Promise<void>
  swap?: () => void
  viewTransition?: { skipTransition?: () => void }
}
export type RouterDeps = {
  doc?: Document
  mode: () => Mode
  concept?: () => Concept
  loadG: () => Promise<Gsap>
  geo?: Geometry
  now?: () => number
  later?: (fn: () => void, ms: number) => unknown
  mainSelector?: string
  /** false: don't add document listeners; the caller forwards events to `handlers` (lazy shell stub). */
  listen?: boolean
}

export function dirOf(e: NavEvent): Dir {
  const hinted = (e.sourceElement?.closest('[data-nav-dir]') as HTMLElement | null)?.dataset.navDir
  if (hinted === 'lateral' || hinted === 'forward' || hinted === 'back') return hinted
  return e.direction === 'back' ? 'back' : 'forward'
}

export function freeze(el: HTMLElement, r: DOMRect, vpH: number) {
  el.classList.add('choreo-ghost')
  el.setAttribute('aria-hidden', 'true')
  el.removeAttribute('id')
  ;(el as HTMLElement & { inert: boolean }).inert = true
  Object.assign(el.style, {
    position: 'fixed',
    top: `${r.top}px`,
    left: `${r.left}px`,
    width: `${r.width}px`,
    height: `${Math.max(0, Math.min(r.height, vpH - r.top))}px`,
    overflow: 'hidden',
    zIndex: '1',
    pointerEvents: 'none',
  })
  el.querySelectorAll('iframe').forEach((f) => f.remove()) // napplets stop at once
}

let adoptHook: ((el: HTMLElement) => boolean) | null = null

/** The scan concept's phosphor band (mockups shell.js renders it in the shell): one fixed, inert line. */
export function ensureBand(doc: Document): HTMLElement {
  let band = doc.querySelector<HTMLElement>('body > .scanline')
  if (!band) {
    band = doc.createElement('div')
    band.className = 'scanline'
    band.setAttribute('aria-hidden', 'true')
    band.dataset.persist = ''
    doc.body.append(band)
  }
  return band
}

/** where the navigation came from (radiate's origin): the click if it was recent, else the link's centre */
export function originOf(
  ptr: { x: number; y: number; at: number } | null,
  source: Element | undefined,
  at: number,
  geo: Geometry,
): { x: number; y: number } | null {
  if (ptr && at - ptr.at < 1500) return { x: ptr.x, y: ptr.y }
  if (!source) return null
  const r = geo.rect(source)
  return r.width || r.height ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null
}

/**
 * Late-mounting islands (mounted after the enter timeline was built) call this so their
 * content joins the running choreography instead of popping in. Returns false when no
 * enter is running (nothing to join), or when motion is off.
 */
export function adoptLate(el: HTMLElement): boolean {
  return adoptHook ? adoptHook(el) : false
}

export function installChoreoRouter(deps: RouterDeps) {
  const doc = deps.doc ?? document
  const geo = deps.geo ?? domGeometry
  const now = deps.now ?? (() => performance.now())
  const later = deps.later ?? ((fn, ms) => setTimeout(fn, ms))
  const sel = deps.mainSelector ?? 'main'
  const concept = deps.concept ?? (() => 'cascade' as Concept)
  type Ghost = { el: HTMLElement; tl: Timeline | null; startedAt: number; swapped?: boolean; done?: boolean }
  let ghost: Ghost | null = null
  let enter: Timeline | null = null
  let dir: Dir = 'forward'
  let slide: -1 | 0 | 1 = 0 // lateral tab move: +1 = to a tab on the right
  let navigated = false
  let origin: { x: number; y: number } | null = null
  let band: HTMLElement | null = null // the scan band of the exit in flight
  let ptr: { x: number; y: number; at: number } | null = null
  const onPointer = (ev: Event) => {
    const p = ev as PointerEvent
    ptr = { x: p.clientX, y: p.clientY, at: now() }
  }
  doc.addEventListener('pointerdown', onPointer, { capture: true, passive: true })

  const dropGhost = (G: Gsap | null, fast = false) => {
    const g = ghost
    ghost = null
    if (!g) return
    g.tl?.kill()
    if (fast && G)
      G.to(g.el, { opacity: 0, duration: 0.12, ease: EASE.exit, onComplete: () => g.el.remove() })
    else g.el.remove()
  }

  const onPrep = (ev: Event) => {
    const e = ev as NavEvent
    const m = deps.mode()
    dir = dirOf(e)
    slide = dir === 'lateral' ? lateralSign(e.sourceElement) : 0
    origin = originOf(ptr, e.sourceElement, now(), geo)
    navigated = true
    if (m === 'off' || concept() === 'none' || !e.loader) return
    const orig = e.loader
    e.loader = async () => {
      const G = await deps.loadG()
      enter?.pause() // interrupted: whatever is entering freezes and exits from there (no snap)
      enter = null
      dropGhost(G, true)
      const old = doc.querySelector<HTMLElement>(sel)
      if (old) {
        const r = geo.rect(old)
        freeze(old, r, geo.viewport().h)
        if (m === 'full' && slide) {
          // the shared head stays on screen until the swap, so the tab strip never blinks
          const tl = lateralExit(G, old, slide)
          const g: Ghost = { el: old, tl, startedAt: now() }
          ghost = g
          tl.eventCallback('onComplete', () => {
            if (ghost !== g) return
            if (g.swapped) dropGhost(G)
            else g.done = true
          })
          tl.play()
        } else if (m === 'full') {
          const c = concept()
          band = c === 'scan' ? ensureBand(doc) : null
          const tl = exitTimeline(G, old, { dir, concept: c, geo, origin, band })
          ghost = { el: old, tl, startedAt: now() }
          // a mirrored exit plays the enter backwards; scan and deal have their own exits, played forward
          const mirror = isMirror(tl)
          tl.eventCallback(
            mirror ? 'onReverseComplete' : 'onComplete',
            () => ghost?.el === old && dropGhost(G),
          )
          if (mirror) tl.reverse()
          else tl.play()
        } else {
          ghost = { el: old, tl: null, startedAt: now() }
          G.to(old, { opacity: 0, duration: 0.12, ease: EASE.exit })
        }
        later(() => ghost?.el === old && dropGhost(G), TIME.ghostMax * 1000)
      }
      await orig()
    }
  }

  const onSwap = (ev: Event) => {
    const e = ev as NavEvent
    if (!e.swap) return
    const restore = keepRootAttrs(doc.documentElement)
    const g = ghost
    const orig = e.swap
    if (!g) {
      e.swap = () => {
        orig()
        restore()
      }
      return
    }
    e.viewTransition?.skipTransition?.()
    e.swap = () => {
      orig()
      restore()
      // Astro replaces the body: the band keeps sweeping over the new page (scan's enter starts with it)
      if (band && !band.isConnected) doc.body.append(band)
      if (ghost !== g) return
      if (g.done) {
        ghost = null // a finished lateral exit has nothing left to show
        return
      }
      g.swapped = true
      doc.body.append(g.el)
    }
  }

  const onLoad = async () => {
    const main = doc.querySelector<HTMLElement>(`${sel}:not(.choreo-ghost)`)
    doc.documentElement.classList.remove('nw-pre-enter')
    const m = deps.mode()
    if (!main || m === 'off' || concept() === 'none') return
    if (navigated) {
      const h = main.querySelector<HTMLElement>('h1') ?? main
      if (!h.hasAttribute('tabindex')) h.setAttribute('tabindex', '-1')
      h.focus({ preventScroll: true })
    }
    const G = await deps.loadG()
    if (m === 'reduced') {
      G.fromTo(
        main,
        { opacity: 0 },
        { opacity: 1, duration: TIME.reducedFade, ease: EASE.enter, clearProps: 'opacity' },
      )
      return
    }
    const c = concept()
    const tl = slide
      ? lateralEnter(G, main, slide)
      : enterTimeline(G, main, { dir, concept: c, geo, origin: navigated ? origin : null })
    enter = tl
    const ex = ghost?.tl
    // the enter starts once the exit has used its concept's share (cascade half; scan none: with the band)
    const share = slide ? TIME.enterAfterExit : overlapOf(c)
    const wait = ex ? Math.max(0, exitSeconds(ex) * share - (now() - ghost!.startedAt) / 1000) : 0
    G.delayedCall(wait, () => {
      if (enter === tl) tl.play()
    })
    tl.eventCallback('onComplete', () => {
      if (enter === tl) enter = null
    })
  }

  adoptHook = (el) => {
    const tl = enter as (Timeline & { fromTo?: Function; time?: () => number }) | null
    if (!tl || typeof tl.fromTo !== 'function') return false
    tl.fromTo(
      el,
      { opacity: 0, y: 6 },
      { opacity: 1, y: 0, duration: 0.24, ease: EASE.enter },
      Math.max(0, tl.time ? tl.time() : 0),
    )
    return true
  }
  const listen = deps.listen !== false
  if (listen) {
    doc.addEventListener('astro:before-preparation', onPrep)
    doc.addEventListener('astro:before-swap', onSwap)
    doc.addEventListener('astro:page-load', onLoad)
  }
  return {
    handlers: { prep: onPrep, swap: onSwap, load: onLoad },
    /** current enter timeline (e2e audit hook) */
    current: () => enter,
    /** the exit of the navigation in flight, if any (e2e hook) */
    exiting: () => ghost?.tl ?? null,
    uninstall() {
      adoptHook = null
      doc.removeEventListener('pointerdown', onPointer, { capture: true })
      doc.removeEventListener('astro:before-preparation', onPrep)
      doc.removeEventListener('astro:before-swap', onSwap)
      doc.removeEventListener('astro:page-load', onLoad)
    },
  }
}
