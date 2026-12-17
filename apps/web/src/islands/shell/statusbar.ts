// Status-bar health UI (M5.8): source dots + inline source popover (shared prefs state), live age,
// storage, motion/skin quick switches and a preferences drawer. The status bar is transition:persist,
// so this module installs once per document and survives client-side navigations.
import { mount } from 'svelte'
import { prefs, REGISTRY, SOURCES, applyPrefsToRoot, type PrefKey } from '../../prefs/index.ts'
import PrefsPanel from '../prefs/PrefsPanel.svelte'
import SourcePopover from './SourcePopover.svelte'
import { cycle, healthBySource, relativeAge, sourceDots } from './statusbar-logic.ts'

type HealthLike = {
  get(): Record<string, { source: string; state: string }>
  subscribe(fn: () => void): () => void
}

export function installStatusBar(doc: Document = document): () => void {
  const bar = doc.querySelector<HTMLElement>('footer.statusbar')
  if (!bar || bar.dataset.wired) return () => {}
  bar.dataset.wired = 'true'
  const store = prefs()
  const offs: (() => void)[] = []
  const health = (): Record<string, string> => {
    const h = (globalThis as { __nwHealth?: HealthLike }).__nwHealth
    return h ? healthBySource(h.get()) : {}
  }

  const paintDots = () => {
    const dots = sourceDots(SOURCES, store.get('sources.enabled' as PrefKey) as string[], health())
    bar.querySelectorAll<HTMLElement>('.src-seg .src').forEach((el) => {
      const name = el.querySelector('b')?.textContent?.replace('nip-66', 'nip66') ?? ''
      const dot = el.querySelector<HTMLElement>('.dot')
      if (dot && dots[name]) dot.className = `dot ${dots[name]}`
    })
  }
  paintDots()
  offs.push(store.subscribe(paintDots))
  const hs = (globalThis as { __nwHealth?: HealthLike }).__nwHealth
  if (hs) offs.push(hs.subscribe(paintDots))

  // Source popover, anchored above the status bar.
  const trigger = bar.querySelector<HTMLButtonElement>('[data-source-popover]')
  let pop: HTMLElement | null = null
  const closePop = () => {
    pop?.remove()
    pop = null
    trigger?.setAttribute('aria-expanded', 'false')
  }
  trigger?.addEventListener('click', () => {
    if (pop) return closePop()
    pop = doc.createElement('div')
    pop.className = 'statusbar-pop'
    bar.append(pop)
    mount(SourcePopover, { target: pop, props: { health: health() } })
    trigger.setAttribute('aria-expanded', 'true')
  })
  doc.addEventListener('keydown', (e) => e.key === 'Escape' && closePop())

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

  // Storage, motion and skin segments.
  const seg = (cls: string, title: string) => {
    const el = doc.createElement('button')
    el.type = 'button'
    el.className = `seg hide-sm ${cls}`
    el.title = title
    bar.querySelector('.twins')?.before(el)
    return el
  }
  const storageEl = doc.createElement('span')
  storageEl.className = 'seg hide-sm storage'
  bar.querySelector('.twins')?.before(storageEl)
  const paintStorage = () => (storageEl.textContent = doc.documentElement.dataset.storage || 'storage …')
  paintStorage()
  const mo = new MutationObserver(paintStorage)
  mo.observe(doc.documentElement, { attributes: true, attributeFilter: ['data-storage'] })
  offs.push(() => mo.disconnect())

  const motionDef = REGISTRY.find((d) => d.key === 'motion.mode') as { options: readonly string[] }
  const skinDef = REGISTRY.find((d) => d.key === 'appearance.skin') as { options: readonly string[] }
  const motionEl = seg('motion', 'motion: click to change')
  const skinEl = seg('skin', 'skin: click to change')
  const paintSwitches = () => {
    motionEl.textContent = `motion ${store.get('motion.mode' as PrefKey)}`
    skinEl.textContent = String(store.get('appearance.skin' as PrefKey)).replace(/-/g, ' ')
  }
  paintSwitches()
  offs.push(store.subscribe(paintSwitches))
  motionEl.addEventListener('click', () => {
    store.set(
      'motion.mode' as PrefKey,
      cycle(motionDef.options, store.get('motion.mode' as PrefKey) as string),
    )
    applyPrefsToRoot(store)
  })
  skinEl.addEventListener('click', () => {
    store.set(
      'appearance.skin' as PrefKey,
      cycle(skinDef.options, store.get('appearance.skin' as PrefKey) as string),
    )
    applyPrefsToRoot(store)
  })

  // Preferences drawer from the ⋯ menu.
  const menu = bar.querySelector('.menu-pop')
  if (menu) {
    const open = doc.createElement('button')
    open.type = 'button'
    open.className = 'menu-row'
    open.textContent = 'preferences'
    open.dataset.prefsDrawer = ''
    menu.prepend(open)
    let drawer: HTMLElement | null = null
    open.addEventListener('click', () => {
      if (drawer) return void (drawer.remove(), (drawer = null))
      drawer = doc.createElement('aside')
      drawer.className = 'prefs-drawer'
      drawer.setAttribute('aria-label', 'preferences')
      doc.body.append(drawer)
      mount(PrefsPanel, { target: drawer, props: { compact: true } })
    })
  }
  return () => offs.forEach((f) => f())
}

if (typeof document !== 'undefined') installStatusBar()
