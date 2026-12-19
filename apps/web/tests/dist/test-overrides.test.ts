import { describe, expect, it } from 'vitest'
import { walk } from '../../scripts/static-guard.mjs'
import { read } from './helpers'

// Test-only switches (the ?e2e choreography hook and the ?nw-test-relay live-relay override) exist only in
// test builds (PUBLIC_NW_TEST_OVERRIDES=1). A production `pnpm build` must not ship them at all.
const scripts = (): string[] => walk('dist').filter((f: string) => /\.(m?js)$/.test(f))

describe('production build has no test overrides', () => {
  it('ships the islands that would read them (positive control)', () => {
    const all = scripts().map((f) => read(f))
    expect(all.some((s) => s.includes('data-checks-island') || s.includes('checksIsland'))).toBe(true)
  })
  it('contains neither the override parameter nor the e2e hook', () => {
    const hits = scripts().filter((f) => {
      const s = read(f)
      return s.includes('nw-test-relay') || s.includes('__nwChoreo')
    })
    expect(hits).toEqual([])
  })
})
