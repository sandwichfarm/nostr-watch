// Mounts the preferences UI into `[data-prefs-island]` (the full page) on every page load.
import { mount, unmount } from 'svelte'
import PrefsPanel from './PrefsPanel.svelte'
import { adoptLate } from '../../motion/router'

const mounted = new Map<Element, ReturnType<typeof mount>>()

export function mountPrefs(root: ParentNode = document): number {
  for (const [el, app] of mounted) if (!el.isConnected) (unmount(app), mounted.delete(el))
  let n = 0
  for (const el of root.querySelectorAll<HTMLElement>('[data-prefs-island]')) {
    if (mounted.has(el)) continue
    el.replaceChildren()
    mounted.set(el, mount(PrefsPanel, { target: el, props: { compact: el.dataset.compact === 'true' } }))
    adoptLate(el)
    n++
  }
  return n
}

if (typeof document !== 'undefined') {
  document.addEventListener('astro:page-load', () => mountPrefs())
  mountPrefs()
}
