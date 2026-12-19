// Row → detail shared-element morph (M7.4): an element marked data-morph-key on the page you leave
// (a relay row's host cell) hands off to the element with the same key on the page you arrive at
// (the relay header). Transform/opacity only (no layout shift); skipped for reduced/off motion.
import { invert, shouldMorph, type Rect } from './morph-logic.ts'

let pending: { key: string; rect: Rect } | null = null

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
  const r = el.getBoundingClientRect()
  pending = {
    key: el.dataset.morphKey ?? '',
    rect: { left: r.left, top: r.top, width: r.width, height: r.height },
  }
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
  const r = target.getBoundingClientRect()
  const from = invert(p.rect, { left: r.left, top: r.top, width: r.width, height: r.height })
  if (!from) return
  target.style.transformOrigin = '0 0'
  target.animate([{ transform: from }, { transform: 'none' }], {
    duration: 420,
    easing: 'cubic-bezier(.16,1,.3,1)',
  })
})
