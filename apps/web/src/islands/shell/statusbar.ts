// Status-bar health UI (M5.8). The status bar is transition:persist, so this module installs once per
// document and survives client-side navigations. Only the always-on parts live here (vanilla, no prefs
// store, no Svelte): the data age, the storage segment and the control triggers. The prefs-backed
// segments load at idle from statusbar-prefs.ts; the popover and drawer components load when opened.
import { relativeAge } from './statusbar-logic.ts'
import { whenIdle } from '../../layouts/idle.ts'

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

  const trigger = bar.querySelector<HTMLButtonElement>('[data-source-popover]')
  trigger?.addEventListener(
    'click',
    () =>
      void loadPrefs()
        .then((m) => m.toggleSourcePopover(bar, trigger, doc))
        .catch(quiet),
  )

  // Live age of the data (snapshot time until the runtime reports a newer live event).
  const age = bar.querySelector<HTMLElement>('[data-live-age]')
  const time = age?.querySelector('time')
  const tick = () => {
    const live = Number(doc.documentElement.dataset.liveAt || 0)
    const snap = time ? Date.parse(time.dateTime) / 1000 : 0
    const at = Math.max(live, snap)
    if (age && at) {
      age.dataset.mode = live > snap ? 'live' : 'snapshot'
      const b = age.querySelector('b')
      if (b) b.textContent = relativeAge(at)
      if (age.firstChild?.nodeType === 3) age.firstChild.textContent = `${live > snap ? 'live' : 'snapshot'} `
    }
  }
  tick()
  const iv = setInterval(tick, 15_000)
  offs.push(() => clearInterval(iv))

  const storageEl = doc.createElement('span')
  storageEl.className = 'seg hide-sm storage'
  bar.querySelector('.twins')?.before(storageEl)
  const paintStorage = () => (storageEl.textContent = doc.documentElement.dataset.storage || 'storage …')
  paintStorage()
  const mo = new MutationObserver(paintStorage)
  mo.observe(doc.documentElement, { attributes: true, attributeFilter: ['data-storage'] })
  offs.push(() => mo.disconnect())

  const menu = bar.querySelector('.menu-pop')
  if (menu) {
    const open = doc.createElement('button')
    open.type = 'button'
    open.className = 'menu-row'
    open.textContent = 'preferences'
    open.dataset.prefsDrawer = ''
    menu.prepend(open)
    open.addEventListener(
      'click',
      () =>
        void loadPrefs()
          .then((m) => m.togglePrefsDrawer(doc))
          .catch(quiet),
    )
  }

  let disposed = false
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
