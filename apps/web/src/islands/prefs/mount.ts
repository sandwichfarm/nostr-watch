// Mounts the preferences panel into `[data-prefs-island]` (the full page) on every page load, and wires the page's
// own parts (mockups js/pages/preferences.js): the settings search, export, import and the group rail.
import { flushSync, mount, unmount } from 'svelte'
import PrefsPanel from './PrefsPanel.svelte'
import { adoptLate } from '../../motion/router'
import { applyPrefsToRoot, prefs } from '../../prefs/index.ts'
import { exportFileName, filterRows, importSummary } from './logic.ts'

const mounted = new Map<Element, ReturnType<typeof mount>>()

/** Export, import and search in the page head; the rail follows the group in view. Returns a disposer. */
export function wirePage(doc: Document = document): () => void {
  const offs: (() => void)[] = []
  const on = <K extends keyof HTMLElementEventMap>(
    el: Element | null,
    type: K,
    fn: (e: HTMLElementEventMap[K]) => void,
  ) => {
    if (!el) return
    el.addEventListener(type, fn as EventListener)
    offs.push(() => el.removeEventListener(type, fn as EventListener))
  }
  const store = prefs()
  const note = doc.querySelector<HTMLElement>('[data-prefs-note]')
  const say = (t: string) => note && (note.textContent = t)
  const panel = doc.querySelector('[data-prefs-island]')
  const search = doc.querySelector<HTMLInputElement>('[data-prefs-search]')
  // The search box is visible while the settings island is loading.
  if (panel && search?.value) filterRows(panel, search.value)
  on(search, 'input', () => panel && filterRows(panel, search!.value))
  on(doc.querySelector('[data-prefs-export]'), 'click', () => {
    const url = URL.createObjectURL(new Blob([store.exportJson()], { type: 'application/json' }))
    const a = doc.createElement('a')
    a.href = url
    a.download = exportFileName()
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  })
  const file = doc.querySelector<HTMLInputElement>('[data-prefs-file]')
  on(doc.querySelector('[data-prefs-import]'), 'click', () => file?.click())
  on(file, 'change', async () => {
    const f = file?.files?.[0]
    if (!f || f.size > 64 * 1024) return void say('file too large or missing')
    say(importSummary(store.importJson(await f.text())))
    applyPrefsToRoot(store)
    file!.value = ''
  })
  // the rail marks the group in view (mockup: an IntersectionObserver over the groups)
  const links = [...doc.querySelectorAll<HTMLAnchorElement>('[data-prefs-rail] a')]
  if (links.length && typeof IntersectionObserver === 'function') {
    const io = new IntersectionObserver(
      (es) =>
        es.forEach((e) => {
          if (!e.isIntersecting) return
          for (const l of links)
            l.setAttribute('aria-current', String(l.getAttribute('href') === `#${e.target.id}`))
        }),
      { rootMargin: '-30% 0px -60% 0px' },
    )
    doc.querySelectorAll('[data-prefs-island] .pref-group[id]').forEach((g) => io.observe(g))
    offs.push(() => io.disconnect())
  }
  return () => offs.forEach((f) => f())
}

let unwire: (() => void) | null = null

export function mountPrefs(root: ParentNode = document): number {
  for (const [el, app] of mounted) if (!el.isConnected) (unmount(app), mounted.delete(el))
  let n = 0
  for (const el of root.querySelectorAll<HTMLElement>('[data-prefs-island]')) {
    if (el.closest('.choreo-ghost')) continue // a leaving page's inert copy (motion/router › snapshot)
    if (mounted.has(el)) continue
    el.replaceChildren()
    mounted.set(el, mount(PrefsPanel, { target: el, props: { compact: el.dataset.compact === 'true' } }))
    flushSync() // onMount and its first render run now, so the enter adopts the island's real DOM
    adoptLate(el)
    n++
  }
  if (n) {
    unwire?.()
    unwire = wirePage()
  }
  return n
}

if (typeof document !== 'undefined') {
  document.addEventListener('astro:page-load', () => mountPrefs())
  mountPrefs()
}
