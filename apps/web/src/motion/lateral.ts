// Lateral moves between tab sub-pages (e.g. /relays/…/checks/ → …/info/): the shared head (title, vitals,
// the tab strip itself) stays put; the tab body slides horizontally in the direction of tab order
// (a tab to the right slides in from the right). Reduced motion falls back to the router's fade; off is instant.
import type { Gsap } from './gsap'
import { CLEAR, EASE } from './tokens'
import { rateOf } from './speed'

type Timeline = ReturnType<Gsap['timeline']>
export const SLIDE_PX = 28
export const SLIDE_EXIT_S = 0.22
export const SLIDE_ENTER_S = 0.38

const TABS = 'nav.tabs'

/** +1 when the clicked tab sits after the current one in tab order, -1 when before, 0 when unknown. */
export function lateralSign(source: Element | null | undefined): -1 | 0 | 1 {
  const nav = source?.closest(TABS)
  const link = source?.closest('a')
  if (!nav || !link) return 0
  const links = Array.from(nav.querySelectorAll('a'))
  const to = links.indexOf(link)
  const from = links.findIndex((a) => a.getAttribute('aria-current') === 'page')
  if (to < 0 || from < 0 || to === from) return 0
  return to > from ? 1 : -1
}

/** Split <main> into the shared head (up to and including the tab strip) and the sliding body. */
export function lateralParts(main: Element): { keep: HTMLElement[]; move: HTMLElement[] } {
  const kids = Array.from(main.children).filter((c) => !c.matches('script, style, template')) as HTMLElement[]
  const at = kids.findIndex((c) => c.matches(TABS) || !!c.querySelector(TABS))
  if (at < 0) return { keep: [], move: [main as HTMLElement] }
  return { keep: kids.slice(0, at + 1), move: kids.slice(at + 1) }
}

/** The old page's body slides out opposite to the move; returns a PAUSED timeline (call play()). */
export function lateralExit(G: Gsap, main: Element, sign: number, speed = 1): Timeline {
  const tl = G.timeline({ paused: true })
  if (speed !== 1) tl.timeScale(rateOf(speed))
  const { move } = lateralParts(main)
  if (move.length)
    tl.to(move, { x: -sign * SLIDE_PX, opacity: 0, duration: SLIDE_EXIT_S, ease: EASE.exit }, 0)
  return tl
}

/** The new body slides in from the side of the clicked tab; the shared head is held still (but controlled). */
export function lateralEnter(G: Gsap, main: Element, sign: number, speed = 1): Timeline {
  const tl = G.timeline({ paused: true })
  if (speed !== 1) tl.timeScale(rateOf(speed))
  const { keep, move } = lateralParts(main)
  if (keep.length) tl.fromTo(keep, { opacity: 1 }, { opacity: 1, duration: 0.01, clearProps: CLEAR }, 0)
  if (move.length)
    tl.fromTo(
      move,
      { x: sign * SLIDE_PX, opacity: 0 },
      { x: 0, opacity: 1, duration: SLIDE_ENTER_S, ease: EASE.enter, clearProps: CLEAR },
      0,
    )
  return tl
}
