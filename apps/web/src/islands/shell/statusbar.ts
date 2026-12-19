// Status-bar health UI (M5.8). The status bar is transition:persist, so this module installs once per
// document and survives client-side navigations. Only the always-on parts live here (vanilla, no prefs
// store, no Svelte): the data age, the storage segment and the control triggers. The prefs-backed
// segments load at idle from statusbar-prefs.ts; the popover and drawer components load when opened.
import { relativeAge } from './statusbar-logic.ts'
import { whenIdle } from '../../layouts/idle.ts'
import { installCopy } from '../../layouts/copy.ts'

type PrefsMod = typeof import('./statusbar-prefs.ts')
let mod: Promise<PrefsMod> | null = null
// an import aborted by a navigation (or offline) is dropped and retried on next use, never an unhandled rejection
const loadPrefs = () =>
  (mod ??= import('./statusbar-prefs.ts').catch((e: unknown) => {
    mod = null
    throw e
  }))
const quiet = () => {}

export function installStatusBar(doc: Document = document): () => void {
  const bar = doc.querySelector<HTMLElement>('footer.statusbar')
  if (!bar || bar.dataset.wired) return () => {}
  bar.dataset.wired = 'true'
  const offs: (() => void)[] = []
  installCopy(doc) // every page's `button[data-copy]` (about, sources), with no page script

  // The footer persists across navigations. Browser-only pages have no public document twins.
  const syncTwins = () => {
    const path = doc.location.pathname
    const shown = bar.querySelector<HTMLElement>('[data-shown]')
    if (shown) shown.hidden = !doc.querySelector('[data-relays-island], [data-table-island-host]')
    const page = path.endsWith('/') ? path : `${path}/`
    for (const group of bar.querySelectorAll<HTMLElement>('[data-twin-links]')) {
      group.hidden = !!doc.querySelector('[data-personal-page]')
      for (const link of group.querySelectorAll('a')) {
        link.href = page + (link.textContent === 'md' ? 'index.md' : 'data.json')
      }
    }
  }
  syncTwins()
  doc.addEventListener('astro:page-load', syncTwins)
  offs.push(() => doc.removeEventListener('astro:page-load', syncTwins))

  const trigger = bar.querySelector<HTMLButtonElement>('[data-source-popover]')
  trigger?.addEventListener(
    'click',
    () =>
      void loadPrefs()
        .then((m) => m.toggleSourcePopover(bar, trigger, doc))
        .catch(quiet),
  )

  // Live age of the data (snapshot time until the runtime reports a newer live event). Mockup shell.js › fresh:
  // "snapshot <b>age</b>" from the snapshot, a live dot and the age once live events arrive.
  const age = bar.querySelector<HTMLElement>('[data-live-age]')
  const time = age?.querySelector('time')
  const tick = () => {
    const live = Number(doc.documentElement.dataset.liveAt || 0)
    const snap = time ? Date.parse(time.dateTime) / 1000 : 0
    const at = Math.max(live, snap)
    if (age && at) {
      const isLive = live > snap
      age.dataset.mode = isLive ? 'live' : 'snapshot'
      const b = age.querySelector('b')
      if (b) b.textContent = relativeAge(at)
      if (age.firstChild?.nodeType === 3) age.firstChild.textContent = isLive ? '' : 'snapshot '
      let dot = age.querySelector<HTMLElement>(':scope > .dot')
      if (isLive && !dot) {
        dot = doc.createElement('i')
        dot.className = 'dot live'
        age.prepend(dot)
      } else if (!isLive) dot?.remove()
    }
  }
  tick()
  const iv = setInterval(tick, 15_000)
  offs.push(() => clearInterval(iv))

  const storageEl = bar.querySelector<HTMLElement>('.storage')
  const paintStorage = () => {
    if (storageEl) storageEl.textContent = doc.documentElement.dataset.storage || 'storage …'
  }
  paintStorage()
  const mo = new MutationObserver(paintStorage)
  mo.observe(doc.documentElement, { attributes: true, attributeFilter: ['data-storage'] })
  offs.push(() => mo.disconnect())

  // the ⋯ menu's preferences link opens the drawer in place (a plain link without script)
  const open = bar.querySelector<HTMLAnchorElement>('.menu-pop a[href="/preferences/"]')
  if (open) {
    open.dataset.prefsDrawer = ''
    open.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
      e.preventDefault()
      open.closest('details')?.removeAttribute('open')
      void loadPrefs()
        .then((m) => m.togglePrefsDrawer(doc))
        .catch(quiet)
    })
  }

  // the header's theme toggle (mockups shell.js › themeToggle): flips the resolved scheme and stores it. It is
  // wired here, at idle, to keep it off the initial module graph; the header renders both icons statically.
  const onTheme = (e: Event) => {
    if (!(e.target as Element | null)?.closest?.('[data-theme-toggle]')) return
    const next = doc.documentElement.dataset.scheme === 'light' ? 'dark' : 'light'
    void import('../../prefs/index.ts')
      .then(({ prefs, applyPrefsToRoot }) => {
        const store = prefs()
        store.set('appearance.scheme', next)
        applyPrefsToRoot(store)
      })
      .catch(quiet)
  }
  doc.addEventListener('click', onTheme)
  offs.push(() => doc.removeEventListener('click', onTheme))

  // ⌘K / Ctrl+K (the header's kbd hint, the 404 page's "press ⌘K"): focus the header search until the command
  // palette is wired. Where the header collapses search to its icon, the key opens the relays search instead.
  const onSearchKey = (e: KeyboardEvent) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'k') return
    const input = doc.querySelector<HTMLInputElement>('.shell-header .search input')
    e.preventDefault()
    if (input && input.getClientRects().length) input.focus()
    else doc.location.assign('/relays/')
  }
  doc.addEventListener('keydown', onSearchKey)
  offs.push(() => doc.removeEventListener('keydown', onSearchKey))

  let disposed = false
  // the visitor's number and time styles over the build's text (prefs/display.ts), every page, at idle
  whenIdle(
    () =>
      void import('../../prefs/display.ts')
        .then((m) => {
          if (!disposed) offs.push(m.installDisplay(doc))
        })
        .catch(quiet),
  )
  // single-key shortcuts (/ , t g›r/m/o/s; preferences › accessibility), off the initial module graph
  whenIdle(
    () =>
      void import('./shortcuts.ts')
        .then((m) => m.installAppShortcuts(doc))
        .then((off) => (disposed ? off() : offs.push(off)))
        .catch(quiet),
  )
  whenIdle(
    () =>
      void loadPrefs()
        .then((m) => {
          if (!disposed) offs.push(m.installPrefsSegments(bar, doc))
        })
        .catch(quiet),
  )
  return () => {
    disposed = true
    offs.forEach((f) => f())
  }
}

if (typeof document !== 'undefined') installStatusBar()
