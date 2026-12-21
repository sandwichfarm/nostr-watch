// Choreography engine (ported from the mockups' choreo.js, cascade concept = the owner's pick).
// Declarative API: elements carry data-reveal="<role>" (+ data-reveal-order="n"); shell chrome carries
// data-persist and is never animated. Untagged visible blocks are auto-tagged, so coverage is exhaustive by
// construction (audit() lists any orphan). Exits are the enter built on the old page, played in reverse at 1.8×.
import type { Gsap } from './gsap'
import { CLEAR, EASE, ORDER, PRIM, ROLES, TIME, type Dir, type Role, type Vars } from './tokens'
import { rateOf } from './speed'
import { cssRect, cssViewport } from '../prefs/scale'

type Timeline = ReturnType<Gsap['timeline']>
export type Geometry = {
  rect(el: Element): DOMRect
  viewport(): { w: number; h: number }
  shown(el: Element): boolean
  paints(el: Element): boolean
}

export const domGeometry: Geometry = {
  // layout px (prefs/scale.ts): the rects feed inline px and transforms, which the page zoom scales again
  rect: (el) => cssRect(el),
  viewport: () => cssViewport(),
  shown: (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden',
  paints(el) {
    const cs = getComputedStyle(el)
    return (
      parseFloat(cs.borderTopWidth) > 0 ||
      parseFloat(cs.borderLeftWidth) > 0 ||
      (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent') ||
      (cs.backgroundImage !== 'none' && !el.matches('td, .card, .ev'))
    )
  },
}

const SKIP = 'script, style, template, .choreo-ghost, [data-persist]'

/** numeric phases (mockups' `data-reveal="0|1|2|3|4"`): the role a phase stands for when no selector applies */
const PHASE_ROLE: Record<string, Role> = { 0: 'title', 1: 'toolbar', 2: 'card', 3: 'chart', 4: 'card' }

/** mockups js/choreo.js › roleOf: an explicit role, else inferred from the element, else its phase's role */
export function roleOf(el: Element): Role {
  const d = (el as HTMLElement).dataset?.reveal
  if (d && (ROLES as readonly string[]).includes(d)) return d as Role
  if (el.matches('tr')) return 'row'
  if (el.matches('thead, .panel-head, .section-head, .spec-head')) return 'head'
  if (el.matches('h1, .px-h1, .page-head')) return 'title'
  if (el.matches('.crumb, nav[aria-label="breadcrumb"]')) return 'crumb'
  if (el.matches('.rule, hr')) return 'rule'
  if (el.matches('[data-cells]')) return 'board'
  if (
    el.matches(
      'svg, canvas, iframe, .map, .globe-wrap, .chart, .napplet-slot, .napplet-host, .napplet-pane, .share, .hist',
    )
  )
    return 'chart'
  if (
    el.matches(
      '.app-head, .app-row, .toolbar, .chips, .preset-bar, .seg-ctl, .try, .preset-block, .statline, [role="toolbar"], [role="tablist"]',
    )
  )
    return 'toolbar'
  if (el.matches('.vitals, .tile')) return 'number'
  return (d && PHASE_ROLE[d]) || 'card'
}

/** Every visible block under root: tagged ones, plus auto-tagged untagged ones (exhaustive). */
export function units(root: Element, geo: Geometry = domGeometry): HTMLElement[] {
  const out: HTMLElement[] = []
  const tagged = (el: HTMLElement) => el.dataset.reveal != null || el.dataset.revealAuto != null
  const walk = (el: Element, covered: boolean) => {
    for (const c of Array.from(el.children) as HTMLElement[]) {
      if (c.matches(SKIP) || !geo.shown(c)) continue
      if (tagged(c)) {
        out.push(c)
        // A tagged row already covers all its cells. Avoid a layout/style read for
        // each one unless there are nested reveal targets to collect.
        if (c.querySelector('[data-reveal], [data-reveal-auto]')) walk(c, true)
        continue
      }
      const hasTagged = !!c.querySelector('[data-reveal]')
      if (covered) {
        if (hasTagged) walk(c, true)
        continue
      }
      if (hasTagged) {
        const p = geo.paints(c)
        if (p) {
          c.dataset.revealAuto = ''
          out.push(c)
        }
        walk(c, p)
        continue
      }
      c.dataset.revealAuto = ''
      out.push(c)
    }
  }
  walk(root, false)
  return out
}

export type Group = { role: Role; els: HTMLElement[] }
export function groupsOf(list: HTMLElement[], geo: Geometry = domGeometry): Group[] {
  const m = new Map<number, Group>()
  const keyOf = new Map<HTMLElement, number>()
  for (const el of list)
    keyOf.set(el, el.dataset.revealOrder != null ? Number(el.dataset.revealOrder) : ORDER[roleOf(el)])
  // a block that holds other blocks (a table frame and its rows) arrives no later than the first of them:
  // otherwise it would keep them hidden and then reveal them all at once, as one block
  for (let pass = 0, changed = true; changed && pass < 4; pass++) {
    changed = false
    for (const el of list)
      for (const inner of list) {
        if (inner === el || keyOf.get(inner)! >= keyOf.get(el)! || !el.contains(inner)) continue
        keyOf.set(el, keyOf.get(inner)!)
        changed = true
      }
  }
  for (const el of list) {
    const key = keyOf.get(el)!
    if (!m.has(key)) m.set(key, { role: roleOf(el), els: [] })
    m.get(key)!.els.push(el)
  }
  const reading = (a: Element, b: Element) => {
    const x = geo.rect(a)
    const y = geo.rect(b)
    return Math.abs(x.top - y.top) > 6 ? x.top - y.top : x.left - y.left
  }
  return [...m.keys()]
    .sort((a, b) => a - b)
    .map((k) => {
      const g = m.get(k)!
      g.els.sort(reading)
      return g
    })
}

export function inView(r: DOMRect, vp: { w: number; h: number }): boolean {
  return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < vp.h && r.right > 0 && r.left < vp.w
}

type Pt = { x: number; y: number }
type Ctx = { dir: Dir; origin?: Pt | null; geo: Geometry; band?: Element | null }
type VarsFor = (role: Role, g: Group) => Vars | null
type ChainOpts = { eachFor?: (role: Role) => number }

// A mirrored exit runs backwards on a disposable copy. Clearing transforms
// at progress(1) would trigger a style/layout flush per row before it starts.
const fromProps = (tl: Timeline) => (tl.data === 'mirror' ? {} : { clearProps: CLEAR })

/** Chain groups so each starts at TIME.overlap of the previous group's span (mockups choreo.js › chain). */
export function chain(tl: Timeline, groups: Group[], varsFor: VarsFor, { eachFor }: ChainOpts = {}): number {
  let t = 0
  for (const g of groups) {
    const vars = varsFor(g.role, g)
    if (!vars) continue
    const each = eachFor ? eachFor(g.role) : g.role === 'row' ? 0.022 : 0.04
    const n = Math.min(g.els.length, g.role === 'row' ? 30 : 20)
    tl.from(g.els, { ...vars, stagger: { each, from: 'start' }, ...fromProps(tl), data: { role: g.role } }, t)
    t += Math.max(0.05, (vars.duration + each * (n - 1)) * TIME.overlap)
  }
  return t
}

/** cascade: reading-order assembly with the role primitives. Returns the end time. */
export function cascade(tl: Timeline, groups: Group[], dir: Dir): number {
  return chain(tl, groups, (role) => PRIM[role](dir))
}

const clipR = 'inset(0% 100% 0% 0%)'
const clipL = 'inset(0% 0% 0% 100%)'
const centre = (r: DOMRect): Pt => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 })
const readingOrder = (geo: Geometry) => (a: Element, b: Element) => {
  const x = geo.rect(a)
  const y = geo.rect(b)
  return Math.abs(x.top - y.top) > 6 ? x.top - y.top : x.left - y.left
}
/** the scan band's position (0 at the top, 1 at the bottom) of a block: its first 40 px */
const bandAt = (r: DOMRect, h: number, back: boolean) => {
  const y = Math.min(1, Math.max(0, (r.top + Math.min(r.height, 40) / 2) / h))
  return (back ? 1 - y : y) * 0.4
}

type ConceptDef = {
  /** builds the enter chain on `groups`; returns the chain's nominal end */
  enter?: (tl: Timeline, groups: Group[], ctx: Ctx) => number
  /** an explicit exit (played forward at 1×); without one the exit is the enter mirrored (#21) */
  exit?: (tl: Timeline, list: HTMLElement[], ctx: Ctx) => void
  /** the share of the exit that runs before the enter starts (default TIME.enterAfterExit) */
  overlap?: number
}

/** The page transitions (mockups js/choreo.js › CONCEPTS), chosen in preferences › motion › page transition. */
export const CONCEPTS: Record<Concept, ConceptDef> = {
  // 1 · cascade (the pick): reading-order assembly, role primitives, groups overlap at 45%.
  cascade: { enter: (tl, groups, { dir }) => cascade(tl, groups, dir) },
  // 2 · radiate: spatial; every block is delayed by its distance from where you clicked.
  radiate: {
    enter: (tl, groups, { origin, geo }) => {
      const all = groups.flatMap((g) => g.els)
      const vp = geo.viewport()
      const o = origin ?? { x: vp.w / 2, y: vp.h / 3 }
      const dist = (el: Element) => {
        const c = centre(geo.rect(el))
        return Math.hypot(c.x - o.x, c.y - o.y)
      }
      const max = Math.max(1, ...all.map(dist))
      for (const el of all) {
        const r = geo.rect(el)
        const c = centre(r)
        const sm = r.height < 60
        tl.from(
          el,
          {
            opacity: 0,
            scale: sm ? 0.9 : 0.97,
            x: (o.x - c.x) * 0.05,
            y: (o.y - c.y) * 0.05,
            duration: 0.5,
            ease: sm ? EASE.emphasis : EASE.enter,
            ...fromProps(tl),
            data: { role: roleOf(el) },
          },
          (dist(el) / max) * 0.36,
        )
      }
      return 0.36
    },
  },
  // 3 · scan: a phosphor band sweeps the content (up when you go back); old blocks switch off and new ones on
  // as it passes, with a brief overexposure. The exit runs at 1× keyed to the band; the enter starts with it.
  scan: {
    enter: (tl, groups, { dir, geo }) => {
      const h = geo.viewport().h
      const back = dir === 'back'
      for (const el of groups.flatMap((g) => g.els))
        tl.from(
          el,
          {
            opacity: 0,
            filter: 'brightness(1.9)',
            y: back ? -4 : 4,
            duration: 0.34,
            ease: EASE.enter,
            clearProps: CLEAR,
            data: { role: roleOf(el) },
          },
          bandAt(geo.rect(el), h, back),
        )
      return 0.4
    },
    exit: (tl, list, { dir, geo, band }) => {
      const h = geo.viewport().h
      const back = dir === 'back'
      for (const el of list)
        tl.to(
          el,
          {
            opacity: 0,
            filter: 'brightness(1.9)',
            duration: 0.14,
            ease: EASE.exit,
            data: { role: roleOf(el) },
          },
          Math.max(0, bandAt(geo.rect(el), h, back) - 0.04),
        )
      if (band)
        tl.fromTo(
          band,
          { opacity: 0.95, y: back ? h * 0.9 : 0 },
          { opacity: 0, y: back ? 0 : h * 0.9, duration: 0.44, ease: EASE.data, data: { role: 'band' } },
          0,
        )
    },
    overlap: 0,
  },
  // 4 · deal: depth; the old page recedes, the new one is dealt in from below (above going back), edges first.
  deal: {
    enter: (tl, groups, { dir, geo }) => {
      const all = groups.flatMap((g) => g.els).sort(readingOrder(geo))
      const up = dir === 'back' ? -1 : 1
      tl.from(
        all,
        {
          opacity: 0,
          y: (_i: number, el: Element) => (geo.rect(el).height < 60 ? 10 : 22) * up,
          scale: 1.02,
          duration: 0.5,
          ease: EASE.enter,
          stagger: { each: Math.min(0.03, 0.4 / Math.max(1, all.length)), from: 'edges' },
          clearProps: CLEAR,
          data: { role: 'card' },
        },
        0,
      )
      return 0.3
    },
    exit: (tl, list) => {
      tl.to(
        list,
        {
          opacity: 0,
          scale: 0.965,
          y: -6,
          duration: 0.2,
          ease: EASE.exit,
          stagger: { each: Math.min(0.015, 0.12 / Math.max(1, list.length)), from: 'center' },
          data: { role: 'card' },
        },
        0,
      )
    },
  },
  // 5 · blocks: the pixel language; stepped (4-frame) wipes in reading order, in the direction of travel.
  blocks: {
    enter: (tl, groups, { dir }) =>
      chain(
        tl,
        groups,
        (role) => ({
          clipPath: dir === 'back' ? clipL : clipR,
          opacity: 0.001,
          duration: role === 'row' ? 0.24 : 0.36,
          ease: EASE.step(4),
        }),
        { eachFor: (role) => (role === 'row' ? 0.018 : 0.035) },
      ),
  },
  none: {},
}

export const CONCEPT_KEYS = Object.keys(CONCEPTS) as Concept[]
export const isConcept = (v: unknown): v is Concept => typeof v === 'string' && v in CONCEPTS
/** the share of an exit that runs before the enter starts (scan: 0, the enter starts with the band) */
export const overlapOf = (c: Concept): number => CONCEPTS[c]?.overlap ?? TIME.enterAfterExit

export type Concept = 'cascade' | 'radiate' | 'scan' | 'deal' | 'blocks' | 'none'
type Opts = {
  dir?: Dir
  concept?: Concept
  geo?: Geometry
  keep?: Element | null
  origin?: Pt | null
  band?: Element | null
  /** the speed preference's duration multiplier (speed.ts): the timeline's time scale is its inverse */
  speed?: number
}

function visibleUnits(root: Element, geo: Geometry, keep?: Element | null) {
  const vp = geo.viewport()
  return units(root, geo).filter(
    (el) => inView(geo.rect(el), vp) && !(keep && (el === keep || el.contains(keep))),
  )
}

/** Hidden state is applied immediately (no flash of final content); returns a PAUSED timeline. */
export function enterTimeline(
  G: Gsap,
  root: Element,
  { dir = 'lateral', concept = 'cascade', geo = domGeometry, origin, speed = 1 }: Opts = {},
): Timeline {
  const tl = G.timeline({ paused: true })
  const def = CONCEPTS[concept] ?? CONCEPTS.cascade
  def.enter?.(tl, groupsOf(visibleUnits(root, geo), geo), { dir, origin, geo })
  if (def.enter) extras(tl, root, Math.min(0.3, tl.duration() * 0.5), geo)
  if (speed !== 1) tl.timeScale(rateOf(speed))
  return tl
}

/**
 * The data-driven tail of an enter (mockups js/motion.js › reveal): sparkline traces draw and board cells light,
 * starting at 70% of `at`. Only what is on screen; their blocks are already in the chain.
 */
export function extras(tl: Timeline, root: Element, at: number, geo: Geometry = domGeometry): void {
  const vp = geo.viewport()
  const vis = (el: Element) => {
    const r = geo.rect(el)
    return r.bottom > 0 && r.top < vp.h
  }
  for (const p of Array.from(root.querySelectorAll<SVGPathElement>('path.trace')).filter(vis)) {
    const len = typeof p.getTotalLength === 'function' ? p.getTotalLength() || 300 : 300
    tl.fromTo(
      p,
      { strokeDasharray: len, strokeDashoffset: len },
      {
        strokeDashoffset: 0,
        duration: 0.6,
        ease: 'power2.out',
        clearProps: 'strokeDasharray,strokeDashoffset',
        data: { role: 'trace' },
      },
      at * 0.7,
    )
  }
  for (const wrap of Array.from(root.querySelectorAll('[data-cells]')).filter(vis)) {
    const cells = Array.from(wrap.children)
    if (!cells.length) continue
    tl.from(
      cells,
      {
        opacity: 0,
        duration: 0.01,
        stagger: { each: Math.min(0.012, 0.3 / cells.length) },
        ease: 'steps(1)',
        clearProps: 'opacity',
        data: { role: 'cells' },
      },
      at * 0.7,
    )
  }
}

/**
 * The exit on the old content, PAUSED. A concept with its own exit (scan, deal) plays it forward at 1×; every
 * other is the mirror (#21): the enter built on the old content, parked at its end, to be played in reverse at
 * 1.8× (`tl.data === 'mirror'`).
 */
export function exitTimeline(
  G: Gsap,
  root: Element,
  { dir = 'lateral', concept = 'cascade', geo = domGeometry, keep, origin, band, speed = 1 }: Opts = {},
): Timeline {
  const tl = G.timeline({ paused: true })
  const def = CONCEPTS[concept] ?? CONCEPTS.cascade
  const list = visibleUnits(root, geo, keep)
  if (def.exit) {
    def.exit(tl, list, { dir, origin, geo, band })
    if (speed !== 1) tl.timeScale(rateOf(speed))
    return tl
  }
  tl.data = 'mirror'
  def.enter?.(tl, groupsOf(list, geo), { dir, origin, geo })
  tl.progress(1).timeScale(TIME.exitScale * rateOf(speed))
  return tl
}
/** a mirrored exit is played in reverse; an explicit one forward */
export const isMirror = (tl: Timeline) => tl.data === 'mirror'
/** real seconds of an exit; GSAP reports a reversed timeline's time scale as negative */
export const exitSeconds = (tl: Timeline) => tl.duration() / Math.abs(tl.timeScale() || 1)

/** Orphans: visible text/painted elements at t=0 of an enter that no tween controls (e2e uses this). */
export function audit(root: Element, tl: Timeline, geo: Geometry = domGeometry) {
  const targets = new Set<unknown>()
  tl.getChildren(true, true, false).forEach((tw) =>
    (tw as { targets(): unknown[] }).targets().forEach((t) => targets.add(t)),
  )
  const controlled = (el: Element) => {
    for (let e: Element | null = el; e && e !== root.parentElement; e = e.parentElement)
      if (targets.has(e)) return true
    return false
  }
  const vp = geo.viewport()
  const orphans: string[] = []
  let checked = 0
  for (const el of Array.from(root.querySelectorAll('*'))) {
    if (!geo.shown(el) || el.closest('[data-persist], .choreo-ghost')) continue
    if (!inView(geo.rect(el), vp)) continue
    const hasText = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent!.trim())
    if (!hasText && !geo.paints(el) && !el.matches('svg, canvas, img, iframe, input, select, button'))
      continue
    checked++
    if (!controlled(el))
      orphans.push(`${el.tagName.toLowerCase()} "${(el.textContent || '').trim().slice(0, 24)}"`)
  }
  return { orphans: [...new Set(orphans)].slice(0, 20), count: orphans.length, checked }
}
