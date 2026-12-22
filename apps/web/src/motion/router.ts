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
  groupsOf,
  inView,
  units,
  CONCEPTS,
  exitTimeline,
  domGeometry,
  isMirror,
  overlapOf,
  type Concept,
  type Geometry,
} from './choreo'
import type { Gsap } from './gsap'
import { EASE, TIME, type Dir } from './tokens'
import { lateralEnter, lateralExit, lateralParts, lateralSign } from './lateral'
import { keepRootAttrs } from './carry'
import { keepPrefLinks } from './pref-links'
import { scaled } from './speed'
import { uiZoom } from '../prefs/scale'
import type { LoaderNav } from './loader/index'

type Timeline = ReturnType<Gsap['timeline']>
type Child = {
  targets?: () => unknown[]
  startTime?: () => number
  endTime?: (includeRepeats?: boolean) => number
  kill?: () => void
}
type AdoptTl = Timeline & {
  add?: (child: unknown, at: number) => unknown
  time?: () => number
  getChildren?: (nested: boolean, tweens: boolean, timelines: boolean) => Child[]
}
export type Mode = 'full' | 'reduced' | 'off'
type NavEvent = Event & {
  direction?: string
  sourceElement?: Element
  loader?: () => Promise<void>
  swap?: () => void
  newDocument?: Document
  viewTransition?: { skipTransition?: () => void; ready?: Promise<void> }
}
export type RouterDeps = {
  doc?: Document
  mode: () => Mode
  concept?: () => Concept
  /** the speed preference's duration multiplier (speed.ts › speedFactor), read at each navigation */
  speed?: () => number
  loadG: () => Promise<Gsap>
  geo?: Geometry
  now?: () => number
  later?: (fn: () => void, ms: number) => unknown
  mainSelector?: string
  /** false: don't add document listeners; the caller forwards events to `handlers` (lazy shell stub). */
  listen?: boolean
  /** the loading graphic (loader/index.ts › createLoaderGate): armed at each choreographed navigation */
  loader?: { begin(o: { still: boolean; speed: number }): LoaderNav | null }
  /**
   * Island hosts whose static content the island replaces with something else (the relays view named in the URL):
   * the enter waits for them to mount (at most TIME.islandWait), so it runs on what stays, never on a stand-in.
   */
  awaitIslands?: string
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

/**
 * The leaving page as an inert snapshot: a deep copy (identicon canvases repainted) takes the live <main>'s place,
 * and the exit plays on the copy. The live islands keep their own DOM, detached, until Astro's swap unmounts
 * them, so nothing in the leaving page is torn out mid-exit and no live view keeps working under the new page.
 */
export function snapshot(live: HTMLElement): HTMLElement {
  const copy = live.cloneNode(true) as HTMLElement
  const from = live.querySelectorAll('canvas')
  copy.querySelectorAll('canvas').forEach((c, i) => {
    const src = from[i]
    if (!src || !src.width || !src.height) return
    try {
      c.getContext('2d')?.drawImage(src, 0, 0)
    } catch {
      /* a canvas we can't read stays blank */
    }
  })
  live.replaceWith(copy)
  return copy
}

/**
 * Astro's head swap drops the stylesheets only the leaving page had (its page-scoped styles), which would
 * re-flow the ghost mid-exit. Put them back first in <head> (the new page's rules still win a tie) until the
 * ghost is removed; returns the re-inserted ones.
 */
/**
 * A stylesheet <link> taken out of <head> and put back is fetched and parsed again: until then the ghost renders
 * without it (one frame or many, under load), a re-flow. So the leaving page's own links are never taken out:
 * each gets a matching link in the incoming document, which Astro's head swap takes for "already on the page"
 * (same href) and drops, leaving the old one in place (ahead of the new page's sheets, which still win a tie).
 * Returns the pinned links, to remove with the ghost.
 */
export function pinLinks(before: Element[], next: Document | undefined): Element[] {
  if (!next?.head) return []
  const pinned: Element[] = []
  const has = new Set(
    Array.from(next.head.querySelectorAll('link[rel="stylesheet"]'), (l) => l.getAttribute('href')),
  )
  for (const el of before) {
    const href = el.matches('link[rel="stylesheet"]') ? el.getAttribute('href') : null
    if (!href || has.has(href)) continue
    const twin = next.createElement('link')
    twin.rel = 'stylesheet'
    twin.setAttribute('href', href)
    next.head.append(twin)
    pinned.push(el)
  }
  return pinned
}

export function keepStyles(doc: Document, before: Element[]): Element[] {
  const dropped = before.filter((el) => !el.isConnected)
  for (const el of dropped.reverse()) doc.head.prepend(el)
  return dropped.reverse()
}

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
  const speed = () => {
    const f = deps.speed?.() ?? 1
    return f > 0 && Number.isFinite(f) ? f : 1
  }
  /** the ghost's and the hold's hard cap, in ms: longer when the speed setting stretches the timelines */
  const capMs = () => scaled(TIME.ghostMax, Math.max(1, speed())) * 1000
  type Ghost = {
    el: HTMLElement
    tl: Timeline | null
    startedAt: number
    swapped?: boolean
    done?: boolean
    /** the leaving page's own stylesheets, kept while it is on screen (see keepStyles) */
    css?: Element[]
  }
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
    const z = uiZoom(doc) // pointer coordinates are visual px; the geometry is layout px
    ptr = { x: p.clientX / z, y: p.clientY / z, at: now() }
  }
  doc.addEventListener('pointerdown', onPointer, { capture: true, passive: true })

  let lastG: Gsap | null = null
  let started = false // the enter in flight has begun playing
  let seq = 0 // navigations; a stale delayed start is ignored
  let held: { release: () => void } | null = null
  let lapsed = false // the hold's cap showed the page before its page-load (no enter for it)
  let pending: LoaderNav | null = null // the loading graphic of the navigation in flight
  let leaving = false // a navigation is under way and its page has not been swapped in yet
  let entered = 0 // the navigation whose page has had its page-load (0: the hard load, which may repeat)
  /** The loader opens only on an empty screen: the leaving page's copy has gone and the next page is still held. */
  const clearScreen = () => {
    if (!ghost || ghost.done) pending?.clear()
  }
  const remove = (g: Ghost) => {
    g.el.remove()
    g.css?.forEach((c) => c.remove())
  }
  const dropGhost = (G: Gsap | null, fast = false) => {
    const g = ghost
    ghost = null
    if (!g) return
    if (!fast) clearScreen()
    g.tl?.kill()
    if (fast && G) G.to(g.el, { opacity: 0, duration: 0.12, ease: EASE.exit, onComplete: () => remove(g) })
    else remove(g)
  }
  /**
   * Between Astro's swap and page-load the new <main> would paint in full, then vanish when its enter applies the
   * hidden state (a flash). Hold it hidden until the enter is built; a lateral move holds only the sliding body.
   */
  const hold = (main: HTMLElement) => {
    const token = seq
    held?.release()
    const root = doc.documentElement
    const parts = slide ? lateralParts(main).move : []
    if (slide) parts.forEach((p) => (p.style.opacity = '0'))
    // nw-held: the hard load's 800 ms safety timer (prefs/head-script) must not lift this hold
    else root.classList.add('nw-pre-enter', 'nw-held')
    let done = false
    const h = {
      release: () => {
        if (done) return
        done = true
        if (held === h) held = null
        if (slide) parts.forEach((p) => (p.style.opacity = ''))
        else root.classList.remove('nw-pre-enter', 'nw-held')
      },
    }
    held = h
    lapsed = false
    // whatever happens, never leave the page hidden; a newer navigation has its own caps
    later(() => token === seq && lapse(h), capMs())
  }

  const onPrep = (ev: Event) => {
    const e = ev as NavEvent
    const token = ++seq
    const m = deps.mode()
    dir = dirOf(e)
    slide = dir === 'lateral' ? lateralSign(e.sourceElement) : 0
    origin = originOf(ptr, e.sourceElement, now(), geo)
    navigated = true
    awaiting = null
    pending?.drop()
    pending = null
    leaving = false
    if (m === 'off' || concept() === 'none' || !e.loader) return
    leaving = true
    const orig = e.loader
    e.loader = async () => {
      if (token !== seq) return orig()
      // armed at the click: it mounts only if the next page is still not here after its delay, behind the exit
      const nav = deps.loader?.begin({ still: m === 'reduced', speed: speed() }) ?? null
      pending = nav
      let here = false // the next page has arrived, and the animation library had not
      try {
        // Start the network request before measuring and animating the outgoing table.
        const page = orig()
        // a task later: a library that is already loaded always gets to play the exit, however fast the page is
        const late = page.then(() => new Promise<void>((r) => setTimeout(r))).then(() => void (here = true))
        // The exit never holds the next page up: with the animation library still downloading when the page is
        // here, it is swapped in without one (and held as usual), rather than left waiting behind the old page.
        await Promise.all([page, Promise.race([late, choreographed(() => here)])])
        // The HTML can arrive well before the new page can paint. onLoad ends the loader
        // when the view is ready. Bound it even if Astro abandons the swap.
        later(() => {
          if (token !== seq || !leaving) return nav?.ready()
          leaving = false
          unhold()
          nav?.ready()
        }, capMs())
      } catch (error) {
        nav?.ready()
        if (token === seq) {
          seq++
          leaving = false
          unhold() // the page left behind may itself still have been held
        }
        throw error
      }
    }
    const choreographed = async (here: () => boolean) => {
      // The page being left was itself never shown (a click while it was still held): there is nothing to animate
      // out, and a copy of it would flash. The screen is already clear.
      if (held && doc.documentElement.classList.contains('nw-held')) {
        dropGhost(lastG)
        return clearScreen()
      }
      const G = await deps.loadG().catch(() => null)
      // an interrupted download, or one that comes after the next page, must not freeze that page
      if (!G || token !== seq || here()) return
      lastG = G
      enter?.pause() // interrupted: whatever is entering freezes and exits from there (no snap)
      enter = null
      rebuild = null
      dropGhost(G, true)
      const live = doc.querySelector<HTMLElement>(`${sel}:not(.choreo-ghost)`)
      if (live) {
        const r = geo.rect(live)
        const old = snapshot(live)
        freeze(old, r, geo.viewport().h)
        if (m === 'full' && slide) {
          // the shared head stays on screen until the swap, so the tab strip never blinks
          const tl = lateralExit(G, old, slide, speed())
          const g: Ghost = { el: old, tl, startedAt: now() }
          ghost = g
          tl.eventCallback('onComplete', () => {
            if (ghost !== g) return
            if (g.swapped) return dropGhost(G)
            g.done = true
            clearScreen()
          })
          tl.play()
        } else if (m === 'full') {
          const c = concept()
          band = c === 'scan' ? ensureBand(doc) : null
          const tl = exitTimeline(G, old, { dir, concept: c, geo, origin, band, speed: speed() })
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
          G.to(old, {
            opacity: 0,
            duration: 0.12,
            ease: EASE.exit,
            onComplete: () => ghost?.el === old && dropGhost(G),
          })
        }
        later(() => ghost?.el === old && dropGhost(G), capMs())
      }
    }
  }

  const onSwap = (ev: Event) => {
    const e = ev as NavEvent
    if (!e.swap) return
    leaving = false
    // before pinLinks reads the incoming head: the pref sheets are the visitor's, not the leaving page's
    keepPrefLinks(doc.head, e.newDocument)
    const restore = keepRootAttrs(doc.documentElement)
    const g = ghost
    const orig = e.swap
    if (!g) {
      e.swap = () => {
        orig()
        restore()
        // the exit had already ended (a next page slower than it): the new page is still held until its enter is
        // built, or it would paint in full and then be hidden by the enter's start state (a flash)
        const fresh = doc.querySelector<HTMLElement>(`${sel}:not(.choreo-ghost)`)
        if (fresh && deps.mode() !== 'off' && concept() !== 'none') hold(fresh)
        pending?.reattach()
        clearScreen()
      }
      return
    }
    // Skipping the browser's animation rejects its ready promise with AbortError.
    void e.viewTransition?.ready?.catch(() => {})
    e.viewTransition?.skipTransition?.()
    const sheets = Array.from(doc.head.querySelectorAll('link[rel="stylesheet"], style'))
    // the leaving page's own links stay where they are (no reload); its <style>s are put back (parsed at once)
    const pinned = g.done ? [] : pinLinks(sheets, e.newDocument)
    e.swap = () => {
      orig()
      restore()
      if (ghost === g && !g.done) g.css = [...keepStyles(doc, sheets), ...pinned]
      else pinned.forEach((c) => c.remove())
      const fresh = doc.querySelector<HTMLElement>(`${sel}:not(.choreo-ghost)`)
      if (fresh && deps.mode() !== 'off') hold(fresh) // reduced too: its fade starts from hidden, never from a painted page
      // Astro replaces the body: the band keeps sweeping over the new page (scan's enter starts with it)
      if (band && !band.isConnected) doc.body.append(band)
      pending?.reattach() // the loading graphic finishes its fade over the new page
      if (ghost !== g) return
      if (g.done) {
        ghost = null // a finished lateral exit has nothing left to show
        clearScreen()
        g.css?.forEach((c) => c.remove())
        return
      }
      g.swapped = true
      doc.body.append(g.el)
    }
  }

  /**
   * The hold's cap. When the next page's scripts are slow (a cold cache after a deploy), astro:page-load, and with it
   * the island wait, can come after the cap. The page and the loader must still be revealed and ended together:
   * a page shown under a loader that is still up, then hidden again and entered once the wait ends, reads as a
   * second load. A wait already under way is released now (enter built and loader ended in the same task); before
   * page-load, the page is shown as it is, the loader ends, and that page-load plays no enter over it.
   */
  const lapse = (h: { release: () => void }) => {
    if (held !== h) return // already released
    if (awaiting) return awaiting()
    h.release()
    lapsed = true
    pending?.ready()
  }
  const unhold = () => {
    held?.release()
    doc.documentElement.classList.remove('nw-pre-enter', 'nw-held')
  }
  const onLoad = async () => {
    const token = seq
    // A page-load is late when the next navigation has already begun (its page's scripts were still downloading at
    // the click), and comes twice when that page's own follows. Only the first one after a swap is this page's:
    // the others must not end the loader of a navigation in flight, or play a page that is already shown again.
    if (leaving || (token && entered === token)) return
    entered = token
    const main = doc.querySelector<HTMLElement>(`${sel}:not(.choreo-ghost)`)
    const m = deps.mode()
    const nav = pending
    if (!main || m === 'off' || concept() === 'none') {
      nav?.ready()
      return unhold()
    }
    const focusTitle = () => {
      if (!navigated) return
      const h = main.querySelector<HTMLElement>('h1') ?? main
      if (!h.hasAttribute('tabindex')) h.setAttribute('tabindex', '-1')
      h.focus({ preventScroll: true })
    }
    let G: Gsap
    try {
      G = await deps.loadG()
    } catch (err) {
      nav?.ready()
      if (token === seq) unhold()
      throw err
    }
    if (token !== seq) return
    lastG = G
    if (lapsed) {
      // the hold's cap already showed this page: an enter now would hide it and play it again
      lapsed = false
      nav?.ready()
      focusTitle()
      return
    }
    if (m === 'reduced') {
      nav?.ready()
      unhold()
      focusTitle()
      G.fromTo(
        main,
        { opacity: 0 },
        { opacity: 1, duration: TIME.reducedFade, ease: EASE.enter, clearProps: 'opacity', lazy: false },
      )
      return
    }
    const c = concept()
    const sp = speed()
    const build = () =>
      slide
        ? lateralEnter(G, main, slide, sp)
        : enterTimeline(G, main, { dir, concept: c, geo, origin: navigated ? origin : null, speed: sp })
    const prepare = () => {
      // the page and the loader change over in one task, whatever building the enter then does
      unhold()
      nav?.ready()
      focusTitle()
      track(build())
      rebuild = () => {
        enter?.progress(1).kill()
        track(build())
      }
    }
    started = false
    const ex = ghost?.tl
    // the enter starts once the exit has used its concept's share (cascade half; scan none: with the band)
    const share = slide ? TIME.enterAfterExit : overlapOf(c)
    const wait = ex ? Math.max(0, exitSeconds(ex) * share - (now() - ghost!.startedAt) / 1000) : 0
    const begin = () => {
      if (token !== seq || !enter || started) return
      started = true
      enter.play()
    }
    const waiting = deps.awaitIslands && main.querySelector(deps.awaitIslands)
    // A soft swap already holds the incoming main hidden. Avoid laying out and building
    // an entire animation for a static table that is about to be replaced.
    const deferBuild = waiting && held
    const t0 = now()
    if (!deferBuild) prepare()
    if (!waiting) {
      return void G.delayedCall(wait, begin)
    }
    const release = () => {
      if (awaiting !== release) return // a later navigation's wait, or already released
      awaiting = null
      if (deferBuild) prepare()
      G.delayedCall(Math.max(0, wait - (now() - t0) / 1000), begin)
    }
    awaiting = release
    later(release, TIME.islandWait * 1000)
  }
  let awaiting: (() => void) | null = null
  let rebuild: (() => void) | null = null
  /**
   * An enter that has played to its end is over even when GSAP never fired its onComplete: a late island kills
   * the replaced content's tweens (adoptHook), which can shorten the timeline under a playhead already past them.
   */
  const settle = () => {
    const e = enter as (Timeline & { paused?: () => boolean; progress?: () => unknown }) | null
    if (e && started && e.paused?.() === false && Number(e.progress?.()) >= 1) enter = null
  }
  const track = (tl: Timeline) => {
    enter = tl
    // GSAP writes a new tween's start state on its next tick, which can come after the next paint: write it now, or
    // the page the hold has just released (or the island just mounted) shows in full for a frame before it enters
    tl.totalTime?.(0)
    tl.eventCallback('onComplete', () => {
      if (enter === tl) enter = null
    })
  }

  adoptHook = (el) => {
    try {
      return adoptInto(el)
    } finally {
      // the stand-in is gone: the held enter starts (on the rebuilt timeline when there was one)
      if (awaiting && !doc.querySelector(`${sel}:not(.choreo-ghost)`)?.querySelector(deps.awaitIslands!))
        awaiting()
    }
  }
  const adoptInto = (el: HTMLElement): boolean => {
    settle() // a finished enter has nothing to join: the island just shows
    const tl = enter as AdoptTl | null
    const G = lastG
    const main = doc.querySelector(`${sel}:not(.choreo-ghost)`)
    if (!tl || !G || !main?.contains(el)) return false
    if (!started && rebuild) {
      rebuild()
      return true
    }
    if (slide || typeof tl.add !== 'function') return true // the sliding body carries the island
    // already playing: the island's own blocks chain in, in the slot of the content they replaced, so
    // whatever had already arrived stays put and the rest arrives on time (as if the island had been there)
    const def = CONCEPTS[concept()] ?? CONCEPTS.cascade
    const vp = geo.viewport()
    const list = units(el, geo).filter((u) => inView(geo.rect(u), vp))
    if (!list.length || !def.enter) return true
    const now = Math.max(0, tl.time?.() ?? 0)
    let at = Infinity
    let gone = 0
    let begun = 0 // of the replaced content's tweens, those that had already started showing it
    for (const tw of tl.getChildren?.(false, true, true) ?? []) {
      if (!tw.targets?.().some((t: unknown) => t instanceof Element && !t.isConnected)) continue
      const t0 = tw.startTime?.() ?? now
      at = Math.min(at, t0)
      gone++
      if (t0 <= now) begun++
      tw.kill?.()
    }
    if (!Number.isFinite(at)) at = now
    const sub = G.timeline({ paused: true })
    def.enter(sub, groupsOf(list, geo), { dir, origin: null, geo })
    // what had already arrived stays shown: the island's blocks are at least as far along as the share of the
    // replaced content that was showing (the island usually has more blocks than the static stand-in it replaces)
    let t = Math.max(0, now - at)
    if (gone && begun) {
      const ends = (sub.getChildren?.(false, true, true) ?? [])
        .map((c) => c.endTime?.() ?? 0)
        .sort((a, b) => a - b)
      const k = Math.ceil((begun / gone) * ends.length) - 1
      if (k >= 0 && k < ends.length) t = Math.max(t, ends[k]!)
    }
    // the parent's playhead drives the child: place it where the parent's time maps to t (GSAP shifts the
    // parent's children and playhead together when that is before its zero, so nothing already shown moves)
    tl.add(sub, now - t)
    sub.play()
    sub.totalTime?.(t) // render at once at the playhead: no frame of wrong state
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
    current: () => {
      settle()
      return enter
    },
    /** the exit of the navigation in flight, if any (e2e hook) */
    exiting: () => ghost?.tl ?? null,
    uninstall() {
      adoptHook = null
      pending?.drop()
      doc.removeEventListener('pointerdown', onPointer, { capture: true })
      doc.removeEventListener('astro:before-preparation', onPrep)
      doc.removeEventListener('astro:before-swap', onSwap)
      doc.removeEventListener('astro:page-load', onLoad)
    },
  }
}
