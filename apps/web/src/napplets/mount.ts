// Mounts napplet slots into `[data-slot-mount]` placeholders on every (client-routed) page load.
// Bundled as an external module (no inline island scripts: the CSP only hashes the head script).
import { flushSync, mount, unmount } from 'svelte'
import NappletSlot from './NappletSlot.svelte'
import { focusRelay, focusMonitors, focusPlaces, isLook, projectionOf, type Projection } from './policy.ts'
import { adoptLate } from '../motion/router.ts'

const mounted = new Map<Element, ReturnType<typeof mount>>()

/**
 * A page's own map/globe switch for a slot (home's `.seg-ctl.xs` in the panel head): `data-switch` names the id of
 * a group of `button[data-projection]` (flat|globe). A click switches the slot's projection live (remembered, as
 * the slot's own tabs are) and the pressed button follows the slot's current view.
 */
function wireSwitch(el: HTMLElement): void {
  const group = el.dataset.switch ? document.getElementById(el.dataset.switch) : null
  if (!group) return
  const buttons = [...group.querySelectorAll<HTMLButtonElement>('button[data-projection]')]
  const press = (name: string | undefined) =>
    buttons.forEach((b) =>
      b.setAttribute('aria-pressed', String(projectionOf(b.dataset.projection) === name)),
    )
  press(el.querySelector<HTMLElement>('[data-napplet-slot]')?.dataset.current)
  for (const b of buttons) {
    if (b.dataset.wired) continue
    b.dataset.wired = 'on'
    b.addEventListener('click', () => {
      const view = projectionOf(b.dataset.projection)
      if (!el.isConnected || !view) return
      const app = mounted.get(el) as unknown as { choose(n: Projection): void } | undefined
      app?.choose(view)
      press(view)
    })
  }
}

export function mountSlots(root: ParentNode = document): number {
  for (const [el, app] of mounted) if (!el.isConnected) (unmount(app), mounted.delete(el))
  let n = 0
  for (const el of root.querySelectorAll<HTMLElement>('[data-slot-mount]')) {
    if (el.closest('.choreo-ghost')) continue // a leaving page's inert copy (motion/router › snapshot)
    if (mounted.has(el)) continue
    // `data-initial` is a projection (flat|globe); a legacy napplet name reads as its view
    const initial: Projection = projectionOf(el.dataset.initial) ?? 'flat'
    el.replaceChildren()
    mounted.set(
      el,
      mount(NappletSlot, {
        target: el,
        props: {
          id: el.dataset.slotMount || 'monitors',
          initial,
          label: el.dataset.label || 'monitors',
          chrome: el.dataset.chrome !== 'off',
          fill: el.dataset.fill === 'on',
          look: isLook(el.dataset.look) ? el.dataset.look : 'default',
          relay: focusRelay(el.dataset.relay),
          monitors: focusMonitors(el.dataset.monitors),
          places: focusPlaces(el.dataset.places),
          compact: el.dataset.compact === 'on',
        },
      }),
    )
    wireSwitch(el)
    flushSync() // onMount and its first render run now, so the enter adopts the island's real DOM
    adoptLate(el)
    n++
  }
  return n
}

if (typeof document !== 'undefined') {
  document.addEventListener('astro:page-load', () => mountSlots())
  mountSlots()
}
