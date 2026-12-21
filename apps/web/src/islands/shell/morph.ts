// Row → detail shared-element morph (M7.4): an element marked data-morph-key on the page you leave
// (a relay row's host cell) hands off to the element with the same key on the page you arrive at
// (the relay header). Transform/opacity only (no layout shift); skipped for reduced/off motion.
import { invert, shouldMorph, type Rect } from './morph-logic.ts'

let pending: { key: string; rect: Rect } | null = null

/** The rect in layout px: the transform below is scaled by the large-screen zoom (prefs/scale.ts › cssRect,
 * inlined because this module loads on every page and that one doesn't have to). */
function rectOf(el: Element): Rect {
  const r = el.getBoundingClientRect()
  const z = (document.documentElement as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom || 1
  return { left: r.left / z, top: r.top / z, width: r.width / z, height: r.height / z }
}

document.addEventListener('click', (e) => {
  const a = (e.target as Element | null)?.closest?.('a[href]')
  const el =
    a?.querySelector<HTMLElement>('[data-morph-key]') ??
    (a?.closest('[data-morph-key]') as HTMLElement | null)
  pending = null
  if (
    !a ||
    !el ||
    e.defaultPrevented ||
    (e as MouseEvent).button !== 0 ||
    (e as MouseEvent).metaKey ||
    (e as MouseEvent).ctrlKey
  )
    return
  pending = { key: el.dataset.morphKey ?? '', rect: rectOf(el) }
})

document.addEventListener('astro:page-load', () => {
  const p = pending
  pending = null
  const root = document.documentElement
  if (!p || !shouldMorph(root.dataset.motion, root.dataset.transitions, p.key)) return
  const target = [...document.querySelectorAll<HTMLElement>('[data-morph-key]')].find(
    (n) => n.dataset.morphKey === p.key,
  )
  if (!target || typeof target.animate !== 'function') return
  const from = invert(p.rect, rectOf(target))
  if (!from) return
  target.style.transformOrigin = '0 0'
  target.animate([{ transform: from }, { transform: 'none' }], {
    duration: 420,
    easing: 'cubic-bezier(.16,1,.3,1)',
  })
})
