import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { runGuard, walk } from '../../scripts/static-guard.mjs'

describe('built output is static files only', () => {
  it('dist exists (run `pnpm build` first)', () => {
    expect(existsSync('dist/index.html')).toBe(true)
  })

  it('passes the static-only guard', () => {
    expect(runGuard(process.cwd())).toEqual([])
  })

  it('contains only static file types', () => {
    const bad = walk('dist').filter(
      (p: string) => !/\.(html|md|json|txt|xml|css|js|wasm|woff2?|svg|png|ico|webmanifest|jpg|webp)$/.test(p),
    )
    expect(bad).toEqual([])
  })
})
