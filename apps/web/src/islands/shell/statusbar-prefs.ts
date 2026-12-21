// The prefs-backed parts of the status bar, loaded at idle by statusbar.ts (or on first use of a control):
// source dots, motion/skin quick switches, the source popover and the preferences drawer. The Svelte
// components themselves load only when their popover/drawer opens.
import { cssRect } from '../../prefs/scale'
import { prefs, REGISTRY, SOURCES, applyPrefsToRoot, type PrefKey } from '../../prefs/index.ts'
import { localMonitor, type LocalState } from '../../local/monitor.ts'
import { cycle, sourceDots } from './statusbar-logic.ts'
import { healthLog } from '../../sources/health-log.ts'
import { healthStates } from '../../sources/view.ts'

// per-source state from the runtime health record (sources/health-log.ts: the NIP-66 subscriptions' answers)
const health = (): Record<string, string> => healthStates(healthLog().get())

// The supplemental setting can be off while a separately approved check is running.
// A requested mode is only active after consent, even if it already appears in preferences.
function probeStatus({ mode, pending, stopped }: LocalState, fallback: boolean) {
  if (mode !== 'fallback' && !stopped) return mode
  if (fallback) return 'fallback'
  if (pending) return 'running'
  return mode === 'fallback' ? 'off' : 'paused'
}

/** Dots and quick switches. Returns a disposer. */
export function installPrefsSegments(bar: HTMLElement, doc: Document = document): () => void {
  const store = prefs()
  const offs: (() => void)[] = []
  const LABEL: Record<string, string> = { rest: 'api', cvm: 'cvm', nip66: 'nip-66' }
  let local = false
  const paintDots = () => {
    const dots = sourceDots(SOURCES, store.get('sources.enabled' as PrefKey) as string[], health())
    const els = [...bar.querySelectorAll<HTMLElement>('.src-seg .dot[data-src]')]
    for (const dot of els) {
      const name = dot.dataset.src ?? ''
      if (dots[name]) {
        dot.className = `dot ${dots[name]}`
        dot.title = `${LABEL[name] ?? name}: ${dots[name]}`
      }
    }
    // "via <the first healthy source in the visitor's order>", else the snapshot (as the sources page's "serving")
    const built = els.map((d) => d.dataset.src ?? '')
    const first = (store.get('sources.order' as PrefKey) as string[]).find(
      (s) => built.includes(s) && dots[s] === 'live',
    )
    const nameEl = bar.querySelector<HTMLElement>('.src-seg .src-name')
    if (nameEl)
      nameEl.textContent = local
        ? 'via local tests'
        : first
          ? `via ${LABEL[first] ?? first}`
          : (nameEl.dataset.snapshotVia ?? 'snapshot')
  }
  paintDots()
  const probes = bar.querySelector<HTMLButtonElement>('.probe-switch')
  const label = probes?.querySelector('b')
  if (probes) offs.push(installProbeMenu(bar, probes, doc))
  offs.push(
    localMonitor.subscribe((state) => {
      const active = state.fallback && !state.stopped && !state.error
      if (probes && label) {
        const value = probeStatus(state, active)
        if (label.textContent !== value) {
          label.textContent = value
          probes.toggleAttribute('data-enabled', value !== 'off' && value !== 'paused')
        }
      }
      if (local === active) return
      local = active
      paintDots()
    }),
  )
  offs.push(store.subscribe(paintDots))
  offs.push(healthLog().subscribe(paintDots))

  const seg = (cls: string) => bar.querySelector<HTMLButtonElement>(`.seg.${cls}`)
  const motionDef = REGISTRY.find((d) => d.key === 'motion.mode') as { options: readonly string[] }
  const skinDef = REGISTRY.find((d) => d.key === 'appearance.skin') as { options: readonly string[] }
  const motionEl = seg('motion')
  const skinEl = seg('skin')
  const paintSwitches = () => {
    if (motionEl)
      motionEl.textContent = `motion ${doc.documentElement.dataset.motion ?? store.get('motion.mode' as PrefKey)}`
    if (skinEl) skinEl.textContent = `skin ${store.get('appearance.skin' as PrefKey)}`
  }
  paintSwitches()
  offs.push(store.subscribe(paintSwitches))
  const switcher = (key: PrefKey, options: readonly string[]) => () => {
    store.set(key, cycle(options, store.get(key) as string))
    applyPrefsToRoot(store)
    paintSwitches() // the motion label shows the resolved mode, which applyPrefsToRoot just wrote
  }
  motionEl?.addEventListener('click', switcher('motion.mode' as PrefKey, motionDef.options))
  skinEl?.addEventListener('click', switcher('appearance.skin' as PrefKey, skinDef.options))
  return () => offs.forEach((f) => f())
}

/** The native popover handles early clicks, light dismissal and focus restoration. */
function installProbeMenu(bar: HTMLElement, trigger: HTMLButtonElement, doc: Document) {
  const panel = bar.querySelector<HTMLElement>('#probe-options')
  if (!panel?.showPopover) return () => {}
  const link = panel.firstElementChild
  let revision = 0
  let dispose: (() => void) | undefined
  const place = () => panel.style.setProperty('--probe-x', `${cssRect(trigger).left}px`)
  const hide = () => panel.hidePopover()
  const onFocus = (event: FocusEvent) => {
    if (event.target !== trigger && !panel.contains(event.target as Node)) hide()
  }
  const sync = () => {
    const id = ++revision
    dispose?.()
    dispose = undefined
    if (!panel.matches(':popover-open')) return
    closeSourcePopover(bar.querySelector('[data-source-popover]'))
    bar.querySelector('details.menu')?.removeAttribute('open')
    place()
    void Promise.all([import('svelte'), import('./ProbeMenu.svelte')])
      .then(([svelte, { default: ProbeMenu }]) => {
        if (id !== revision || !panel.matches(':popover-open')) return
        link?.remove()
        const app = svelte.mount(ProbeMenu, { target: panel, props: { trigger, panel } })
        window.addEventListener('resize', place)
        doc.addEventListener('focusin', onFocus)
        dispose = () => {
          window.removeEventListener('resize', place)
          doc.removeEventListener('focusin', onFocus)
          void svelte.unmount(app)
          if (link) panel.append(link)
        }
      })
      .catch(() => {
        if (link && id === revision) panel.append(link)
      })
  }
  panel.addEventListener('toggle', sync)
  doc.addEventListener('astro:before-swap', hide)
  if (panel.matches(':popover-open')) sync()
  return () => {
    revision++
    panel.removeEventListener('toggle', sync)
    doc.removeEventListener('astro:before-swap', hide)
    dispose?.()
  }
}

let pop: HTMLElement | null = null
let escWired = false
let releaseSource: (() => void) | undefined

function closeSourcePopover(trigger: HTMLElement | null) {
  releaseSource?.()
  releaseSource = undefined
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
  const [svelte, { default: SourcePopover }] = await Promise.all([
    import('svelte'),
    import('./SourcePopover.svelte'),
  ])
  if (pop !== el) return
  const app = svelte.mount(SourcePopover, { target: el, props: { health: health() } })
  releaseSource = () => void svelte.unmount(app)
}

let drawer: { close(): void } | null = null

const SVG = 'http://www.w3.org/2000/svg'
/** The mockup's ui icon `x` (core.js › icon), built as nodes. */
function xIcon(doc: Document): SVGSVGElement {
  const svg = doc.createElementNS(SVG, 'svg')
  for (const [k, v] of Object.entries({
    viewBox: '0 0 16 16',
    class: 'ui-icon',
    'aria-hidden': 'true',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.4',
    'stroke-linecap': 'square',
  }))
    svg.setAttribute(k, v)
  const path = doc.createElementNS(SVG, 'path')
  path.setAttribute('d', 'M4 4l8 8M12 4l-8 8')
  svg.append(path)
  return svg
}

/**
 * The preferences drawer (mockups shell.js › openDrawer): a scrim and `aside.drawer` with a header ("preferences",
 * all settings, close) over the compact panel, `first` (a group id) on top. Esc, the scrim and close dismiss it;
 * calling it again while open closes it.
 */
export async function togglePrefsDrawer(doc: Document = document, first = '') {
  if (drawer) return drawer.close()
  const scrim = doc.createElement('div')
  scrim.className = 'scrim'
  const dr = doc.createElement('aside')
  dr.className = 'drawer'
  dr.setAttribute('role', 'dialog')
  dr.setAttribute('aria-modal', 'true')
  dr.setAttribute('aria-label', 'preferences')
  dr.dataset.prefsDrawer = ''
  const head = doc.createElement('header')
  const title = doc.createElement('span')
  title.className = 'px-h2'
  title.textContent = 'preferences'
  const spacer = doc.createElement('span')
  spacer.className = 'spacer'
  const all = doc.createElement('a')
  all.className = 'btn ghost'
  all.href = '/preferences/'
  all.textContent = 'all settings'
  const x = doc.createElement('button')
  x.type = 'button'
  x.className = 'iconbtn'
  x.setAttribute('aria-label', 'close')
  x.append(xIcon(doc))
  head.append(title, spacer, all, x)
  const body = doc.createElement('div')
  body.className = 'body'
  dr.append(head, body)
  doc.body.append(scrim, dr)
  let app: unknown = null
  let unmountFn: ((a: unknown) => void) | null = null
  const esc = (e: KeyboardEvent) => e.key === 'Escape' && close()
  const close = () => {
    if (drawer !== self) return
    drawer = null
    doc.removeEventListener('keydown', esc)
    doc.removeEventListener('astro:before-swap', close)
    if (app && unmountFn) unmountFn(app)
    scrim.remove()
    dr.remove()
  }
  const self = { close }
  drawer = self
  scrim.addEventListener('click', close)
  x.addEventListener('click', close)
  all.addEventListener('click', close)
  doc.addEventListener('keydown', esc)
  doc.addEventListener('astro:before-swap', close)
  const [svelte, { default: PrefsPanel }] = await Promise.all([
    import('svelte'),
    import('../prefs/PrefsPanel.svelte'),
  ])
  if (drawer !== self) return
  unmountFn = (a) => void svelte.unmount(a as Parameters<typeof svelte.unmount>[0])
  app = svelte.mount(PrefsPanel, {
    target: body,
    props: { compact: true, first: first || doc.documentElement.dataset.prefGroup || '' },
  })
  dr.querySelector<HTMLElement>('button, input, select')?.focus()
}
