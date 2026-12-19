import { describe, expect, it } from 'vitest'
import {
  BUDGETS,
  entryAssets,
  firstRelayPage,
  lazyOnly,
  measure,
  staticImports,
} from '../../scripts/budget.mjs'
import { DIST } from './helpers'

// M10.4 lazy boundary: sqlite-wasm, GSAP, the workers (auditor, schemata, storage) and the Kehto host are never in
// a page's initial module graph. Size limits themselves are enforced by `pnpm budget` (scripts/budget.mjs).
describe('budget helpers', () => {
  it('finds static imports only', () => {
    const code = `import{a as b}from"./x.js";import"./y.js";export{c}from"./z.js";const m=import("./lazy.js")`
    expect(staticImports(code).sort()).toEqual(['./x.js', './y.js', './z.js'])
  })
  it('reads entry scripts and stylesheets', () => {
    const html = `<script type="module" src="/_astro/a.js"></script><link rel="stylesheet" href="/_astro/a.css">`
    expect(entryAssets(html)).toEqual({ scripts: ['/_astro/a.js'], styles: ['/_astro/a.css'] })
  })
})

describe('lazy boundary', () => {
  const rules = lazyOnly(DIST)
  it('every lazy-only rule matches a built file (positive control)', () => {
    expect(rules.filter((r) => !r.files.length).map((r) => r.name)).toEqual([])
  })
  it('a real relay section page is measured, not a redirect stub', () => {
    expect(firstRelayPage(DIST)).toMatch(/^\/relays\/wss?\/[^/]+\/$/)
  })
  for (const b of BUDGETS)
    it(`${b.name}: no lazy-only chunk on load`, () => {
      const route = b.route === 'relay-section' ? firstRelayPage(DIST)! : b.route
      const m = measure(DIST, route)
      expect(m.modules.length).toBeGreaterThan(0)
      expect(m.lazyHits).toEqual([])
    })
})
