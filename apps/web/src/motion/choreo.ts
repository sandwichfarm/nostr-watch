// Choreography engine (ported from the mockups' choreo.js, cascade concept = the owner's pick).
// Declarative API: elements carry data-reveal="<role>" (+ data-reveal-order="n"); shell chrome carries
// data-persist and is never animated. Untagged visible blocks are auto-tagged, so coverage is exhaustive by
// construction (audit() lists any orphan). Exits are the enter built on the old page, played in reverse at 1.8×.
import type { Gsap } from './gsap'
import { CLEAR, ORDER, PRIM, ROLES, TIME, type Dir, type Role } from './tokens'

type Timeline = ReturnType<Gsap['timeline']>
export type Geometry = {
  rect(el: Element): DOMRect
  viewport(): { w: number; h: number }
  shown(el: Element): boolean
  paints(el: Element): boolean
}

export const domGeometry: Geometry = {
  rect: (el) => el.getBoundingClientRect(),
  viewport: () => ({ w: innerWidth, h: innerHeight }),
  shown: (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden',
  paints(el) {
    const cs = getComputedStyle(el)
    return (
      parseFloat(cs.borderTopWidth) > 0 ||
      parseFloat(cs.borderLeftWidth) > 0 ||
      (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent') ||
      cs.backgroundImage !== 'none'
    )
  },
}

const SKIP = 'script, style, template, .choreo-ghost, [data-persist]'

export function roleOf(el: Element): Role {
  const d = (el as HTMLElement).dataset?.reveal
  if (d && (ROLES as readonly string[]).includes(d)) return d as Role
  if (el.matches('tr')) return 'row'
  if (el.matches('thead, .panel-head')) return 'head'
  if (el.matches('h1, .page-head')) return 'title'
  if (el.matches('.crumb, nav[aria-label="breadcrumb"]')) return 'crumb'
  if (el.matches('hr, .rule')) return 'rule'
  if (el.matches('[data-cells]')) return 'board'
  if (el.matches('svg, canvas, .map, .chart, .napplet-slot, iframe')) return 'chart'
  if (el.matches('.toolbar, .chips, .preset-bar, [role="toolbar"], [role="tablist"]')) return 'toolbar'
  if (el.matches('.vitals, .tile')) return 'number'
  return 'card'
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
        walk(c, true)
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
  for (const el of list) {
    const role = roleOf(el)
    const key = el.dataset.revealOrder != null ? Number(el.dataset.revealOrder) : ORDER[role]
    if (!m.has(key)) m.set(key, { role, els: [] })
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

/** cascade: chain groups so each starts at TIME.overlap of the previous group's span. Returns the end time. */
export function cascade(tl: Timeline, groups: Group[], dir: Dir): number {
  let t = 0
  for (const g of groups) {
    const vars = PRIM[g.role](dir)
    const each = g.role === 'row' ? 0.022 : 0.04
    const n = Math.min(g.els.length, g.role === 'row' ? 30 : 20)
    tl.from(
      g.els,
      { ...vars, stagger: { each, from: 'start' }, clearProps: CLEAR, data: { role: g.role } },
      t,
    )
    t += Math.max(0.05, (vars.duration + each * (n - 1)) * TIME.overlap)
  }
  return t
}

export type Concept = 'cascade' | 'none'
type Opts = { dir?: Dir; concept?: Concept; geo?: Geometry; keep?: Element | null }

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
  { dir = 'lateral', concept = 'cascade', geo = domGeometry }: Opts = {},
): Timeline {
  const tl = G.timeline({ paused: true })
  if (concept === 'cascade') cascade(tl, groupsOf(visibleUnits(root, geo), geo), dir)
  return tl
}

/** Mirrored exit (#21): the enter built on the old content, parked at its end, to be played in reverse, faster. */
export function exitTimeline(
  G: Gsap,
  root: Element,
  { dir = 'lateral', concept = 'cascade', geo = domGeometry, keep }: Opts = {},
): Timeline {
  const tl = G.timeline({ paused: true })
  if (concept === 'cascade') cascade(tl, groupsOf(visibleUnits(root, geo, keep), geo), dir)
  tl.progress(1).timeScale(TIME.exitScale)
  return tl
}
export const exitSeconds = (tl: Timeline) => tl.duration() / tl.timeScale()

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
