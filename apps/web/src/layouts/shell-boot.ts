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
  // e2e hook: dev, or a test build (PUBLIC_NW_TEST_OVERRIDES=1) with ?e2e. Production builds compile it out
  // (tests/dist/test-overrides.test.ts asserts no __nwChoreo in dist/).
  const testBuild = import.meta.env.PUBLIC_NW_TEST_OVERRIDES === '1'
  if (import.meta.env.DEV || (testBuild && new URLSearchParams(location.search).has('e2e')))
    (window as unknown as { __nwChoreo: unknown }).__nwChoreo = {
      current: r.current,
      audit: (root: Element) => audit(root, r.current()!),
    }
}

let runtimeBooted = false

/**
 * Boots the single applesauce runtime once per full page load (the shell persists across soft
 * navigations). Storage is chosen OPFS → IndexedDB → memory per the `storage.backend` pref.
 * Loaded lazily so sqlite-wasm and applesauce stay out of the first paint.
 */
export async function bootRuntime(): Promise<string> {
  if (runtimeBooted) return document.documentElement.dataset.storage ?? 'memory'
  runtimeBooted = true
  const [{ selectDatabase }, { browserStorageEnv }, { createRuntime, setRuntime }] = await Promise.all([
    import('../runtime/storage/select.ts'),
    import('../runtime/browser-env.ts'),
    import('../runtime/store.ts'),
  ])
  const pref = prefs().get('storage.backend') as 'auto' | 'opfs' | 'idb' | 'memory'
  const selected = await selectDatabase(browserStorageEnv(), pref)
  setRuntime(createRuntime(selected.database, selected.kind))
  document.documentElement.dataset.storage = selected.kind
  document.dispatchEvent(new CustomEvent('nw:storage', { detail: selected.kind }))
  return selected.kind
}
