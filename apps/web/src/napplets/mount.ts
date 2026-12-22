// Mounts napplet slots into `[data-slot-mount]` placeholders on every (client-routed) page load.
// Bundled as an external module (no inline island scripts: the CSP only hashes the head script).
import { flushSync, mount, unmount } from 'svelte'
import NappletSlot from './NappletSlot.svelte'
import { focusRelay, focusMonitors, focusPlaces, isLook, projectionOf, type Projection } from './policy.ts'
import { slotProps } from './slot-props.svelte.ts'
import { adoptLate } from '../motion/router.ts'

const mounted = new Map<Element, ReturnType<typeof mount>>()
const live = new WeakMap<Element, { places: string }>()

/** A page changed a slot's `data-places` (the software page's version bar) and says so with `nw:places` on it. */
export function onPlaces(e: Event): void {
  const el = e.target as HTMLElement
  const props = live.get(el)
  if (props) props.places = focusPlaces(el.dataset.places) // a slot not mounted yet reads them when it is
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
    const props = slotProps({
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
      // monitor-globe's own list of relays starts closed (its toolbar button opens it)
      settings: {
        ...(el.dataset.relaysList === 'hide' ? { 'relays-list': 'hide' } : {}),
        // how it starts: one monitor, many, or each in turn (its own toolbar changes it)
        ...(el.dataset.mode === 'cycle' || el.dataset.mode === 'many' ? { mode: el.dataset.mode } : {}),
        // how a report travels: along the fibre network, not as an arc through the air
        ...(el.dataset.animation === 'fibre' ? { animation: 'fibre' } : {}),
      },
    })
    live.set(el, props)
    mounted.set(el, mount(NappletSlot, { target: el, props }))
    flushSync() // onMount and its first render run now, so the enter adopts the island's real DOM
    adoptLate(el)
    n++
  }
  return n
}

if (typeof document !== 'undefined') {
  document.addEventListener('astro:page-load', () => mountSlots())
  document.addEventListener('nw:places', onPlaces)
  mountSlots()
}
