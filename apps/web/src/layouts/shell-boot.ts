// The persistent shell's always-on script: a few hundred bytes of vanilla TS. Everything heavier (the
// choreography router, the applesauce runtime) arrives by dynamic import after first paint, so it is
// never on the initial module graph (scripts/budget.mjs). Module scripts don't re-run on soft navigation.
import { carryRootAttrs } from '../motion/carry.ts'
import { whenIdle } from './idle.ts'

type Handlers = { prep(e: Event): void; swap(e: Event): void; load(): unknown }
type PrepEvent = Event & { direction?: string; sourceElement?: Element; loader?: () => Promise<void> }

let installed = false
let handlers: Handlers | null = null
let loading: Promise<Handlers> | null = null

export const loadMotion = (): Promise<Handlers> =>
  (loading ??= import('./motion-boot.ts')
    .then((m) => (handlers = m.installMotion()))
    .catch((e: unknown) => {
      loading = null // aborted by a navigation or offline: retried on the next event
      throw e
    }))
const quiet = () => {}

/**
 * Forwards ClientRouter events to the lazily loaded choreography router. A navigation that starts before
 * it has loaded waits for it inside Astro's loader (which also fetches the next page), so the exit still runs.
 */
export function installShell(doc: Document = document): void {
  if (installed) return
  installed = true
  doc.addEventListener('astro:before-preparation', (ev) => {
    if (handlers) return handlers.prep(ev)
    const e = ev as PrepEvent
    const ready = loadMotion().catch(() => null) // no router: navigate without choreography
    const orig = e.loader
    if (!orig) return
    e.loader = async () => {
      const h = await ready
      if (!h) return orig()
      const fwd = { direction: e.direction, sourceElement: e.sourceElement, loader: orig }
      h.prep(fwd as unknown as Event)
      await fwd.loader()
    }
  })
  doc.addEventListener('astro:before-swap', (ev) =>
    handlers ? handlers.swap(ev) : carryRootAttrs(ev, doc.documentElement),
  )
  doc.addEventListener('astro:page-load', () => {
    syncNav(doc)
    if (handlers) return void Promise.resolve(handlers.load()).catch(quiet)
    // what the router's own page-load does first, synchronously: <main> must not wait for the router chunk
    doc.documentElement.classList.remove('nw-pre-enter')
    const go = () =>
      void loadMotion()
        .then((h) => h.load())
        .catch(quiet)
    // full/reduced motion: the hard-load enter waits on lazy GSAP anyway, so load the router alongside it
    if (doc.documentElement.dataset.motion === 'off') return whenIdle(go)
    go()
    // fetch GSAP alongside the router chunk rather than after it (the enter needs both)
    void import('../motion/gsap.ts').then((m) => m.loadGsap()).catch(quiet)
  })
}

const SECTIONS = ['relays', 'monitors', 'operators', 'software']

/**
 * The header nav and the tab bar persist across soft navigations, so their current section is set here
 * from the URL: aria-current on the link, and the glyph in colour (mono otherwise), as on a hard load.
 */
export function syncNav(doc: Document = document): void {
  const seg = doc.location.pathname.split('/')[1] ?? ''
  const current = SECTIONS.includes(seg) ? `/${seg}/` : null
  doc.querySelectorAll<HTMLAnchorElement>('.shell-header .nav a, .tabbar a').forEach((a) => {
    const on = a.getAttribute('href') === current
    if (on) a.setAttribute('aria-current', 'page')
    else a.removeAttribute('aria-current')
    a.querySelector('.glyph')?.classList.toggle('mono', !on)
  })
}

let runtimeBooted = false

/** Boots the applesauce runtime once per full page load, when the browser is idle after first paint. */
export function scheduleRuntime(): void {
  if (runtimeBooted) return
  runtimeBooted = true
  whenIdle(
    () => void import('./runtime-boot.ts').then((m) => m.bootRuntime()).catch(() => (runtimeBooted = false)),
    2000,
  )
}
