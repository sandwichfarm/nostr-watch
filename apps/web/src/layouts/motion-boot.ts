// The choreography router and its e2e hook, loaded by shell-boot.ts after first paint (or on the first
// navigation). Kept out of the initial module graph: it pulls the prefs store and the choreo timelines.
import { audit, installChoreoRouter, loadGsap, type Concept, type Mode } from '../motion/index.ts'
import { prefs } from '../prefs/index.ts'

export function installMotion() {
  const r = installChoreoRouter({
    mode: () => document.documentElement.dataset.motion as Mode,
    concept: () => prefs().get('motion.transitions') as Concept,
    loadG: () => loadGsap(),
    listen: false,
  })
  // e2e hook: dev, or a test build (PUBLIC_NW_TEST_OVERRIDES=1) with ?e2e. Production builds compile it out
  // (tests/dist/test-overrides.test.ts asserts no __nwChoreo in dist/).
  const testBuild = import.meta.env.PUBLIC_NW_TEST_OVERRIDES === '1'
  if (import.meta.env.DEV || (testBuild && new URLSearchParams(location.search).has('e2e')))
    (window as unknown as { __nwChoreo: unknown }).__nwChoreo = {
      current: r.current,
      exiting: r.exiting,
      concept: () => prefs().get('motion.transitions'),
      audit: (root: Element) => audit(root, r.current()!),
    }
  return r.handlers
}
