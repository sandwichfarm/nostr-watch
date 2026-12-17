import { audit, installChoreoRouter, loadGsap, type Concept, type Mode } from '../motion/index.ts'
import { prefs } from '../prefs/index.ts'

let installed = false

/** Runs once per full page load from the persistent shell (module scripts don't re-run on soft navigation). */
export function installShell(): void {
  if (installed) return
  installed = true
  const r = installChoreoRouter({
    mode: () => document.documentElement.dataset.motion as Mode,
    concept: () => prefs().get('motion.transitions') as Concept,
    loadG: () => loadGsap(),
  })
  if (import.meta.env.DEV || new URLSearchParams(location.search).has('e2e'))
    (window as unknown as { __nwChoreo: unknown }).__nwChoreo = {
      current: r.current,
      audit: (root: Element) => audit(root, r.current()!),
    }
}
