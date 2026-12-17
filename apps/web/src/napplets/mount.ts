// Mounts napplet slots into `[data-slot-mount]` placeholders on every (client-routed) page load.
// Bundled as an external module (no inline island scripts: the CSP only hashes the head script).
import { mount, unmount } from 'svelte'
import NappletSlot from './NappletSlot.svelte'
import { focusRelay, focusMonitors, focusPlaces, isLook, isNapplet, type NappletName } from './policy.ts'
import { adoptLate } from '../motion/router.ts'

const mounted = new Map<Element, ReturnType<typeof mount>>()

export function mountSlots(root: ParentNode = document): number {
  for (const [el, app] of mounted) if (!el.isConnected) (unmount(app), mounted.delete(el))
  let n = 0
  for (const el of root.querySelectorAll<HTMLElement>('[data-slot-mount]')) {
    if (mounted.has(el)) continue
    const initial: NappletName = isNapplet(el.dataset.initial) ? el.dataset.initial : 'monitor-map'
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
          look: isLook(el.dataset.look) ? el.dataset.look : 'default',
          relay: focusRelay(el.dataset.relay),
          monitors: focusMonitors(el.dataset.monitors),
          places: focusPlaces(el.dataset.places),
          compact: el.dataset.compact === 'on',
        },
      }),
    )
    adoptLate(el)
    n++
  }
  return n
}

if (typeof document !== 'undefined') {
  document.addEventListener('astro:page-load', () => mountSlots())
  mountSlots()
}
