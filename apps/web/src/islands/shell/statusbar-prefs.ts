// The prefs-backed parts of the status bar, loaded at idle by statusbar.ts (or on first use of a control):
// source dots, motion/skin quick switches, the source popover and the preferences drawer. The Svelte
// components themselves load only when their popover/drawer opens.
import { prefs, REGISTRY, SOURCES, applyPrefsToRoot, type PrefKey } from '../../prefs/index.ts'
import { cycle, healthBySource, sourceDots } from './statusbar-logic.ts'

type HealthLike = {
  get(): Record<string, { source: string; state: string }>
  subscribe(fn: () => void): () => void
}

const health = (): Record<string, string> => {
  const h = (globalThis as { __nwHealth?: HealthLike }).__nwHealth
  return h ? healthBySource(h.get()) : {}
}

const svelteMount = () => import('svelte').then((m) => m.mount)

/** Dots and quick switches. Returns a disposer. */
export function installPrefsSegments(bar: HTMLElement, doc: Document = document): () => void {
  const store = prefs()
  const offs: (() => void)[] = []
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

  const seg = (cls: string, title: string) => {
    const el = doc.createElement('button')
    el.type = 'button'
    el.className = `seg hide-sm ${cls}`
    el.title = title
    bar.querySelector('.twins')?.before(el)
    return el
  }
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
  const switcher = (key: PrefKey, options: readonly string[]) => () => {
    store.set(key, cycle(options, store.get(key) as string))
    applyPrefsToRoot(store)
  }
  motionEl.addEventListener('click', switcher('motion.mode' as PrefKey, motionDef.options))
  skinEl.addEventListener('click', switcher('appearance.skin' as PrefKey, skinDef.options))
  return () => offs.forEach((f) => f())
}

let pop: HTMLElement | null = null
let escWired = false

function closeSourcePopover(trigger: HTMLElement | null) {
  pop?.remove()
  pop = null
  trigger?.setAttribute('aria-expanded', 'false')
}

/** Source popover, anchored above the status bar. */
export async function toggleSourcePopover(bar: HTMLElement, trigger: HTMLElement, doc: Document = document) {
  if (!escWired) {
    escWired = true
    doc.addEventListener('keydown', (e) => e.key === 'Escape' && closeSourcePopover(trigger))
  }
  if (pop) return closeSourcePopover(trigger)
  const el = (pop = doc.createElement('div'))
  el.className = 'statusbar-pop'
  bar.append(el)
  trigger.setAttribute('aria-expanded', 'true')
  const [mount, { default: SourcePopover }] = await Promise.all([
    svelteMount(),
    import('./SourcePopover.svelte'),
  ])
  if (pop === el) mount(SourcePopover, { target: el, props: { health: health() } })
}

let drawer: HTMLElement | null = null

/** Preferences drawer from the ⋯ menu. */
export async function togglePrefsDrawer(doc: Document = document) {
  if (drawer) return void (drawer.remove(), (drawer = null))
  const el = (drawer = doc.createElement('aside'))
  el.className = 'prefs-drawer'
  el.setAttribute('aria-label', 'preferences')
  doc.body.append(el)
  const [mount, { default: PrefsPanel }] = await Promise.all([
    svelteMount(),
    import('../prefs/PrefsPanel.svelte'),
  ])
  if (drawer === el) mount(PrefsPanel, { target: el, props: { compact: true } })
}
