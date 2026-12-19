import { describe, expect, it } from 'vitest'
import { checkAstroConfig, checkDistPaths, checkPackageJson, checkSource, runGuard, walk } from './static-guard.mjs'

describe('static-only guard', () => {
  it('requires output static and no adapter', () => {
    expect(checkAstroConfig("output: 'static'")).toEqual([])
    expect(checkAstroConfig("output: 'server'")).toHaveLength(1)
    expect(checkAstroConfig("output: 'static', adapter: node()")).toEqual(['astro.config: adapters are not allowed'])
  })

  it('bans server adapters in package.json', () => {
    expect(checkPackageJson({ dependencies: { astro: '1' } })).toEqual([])
    expect(checkPackageJson({ devDependencies: { '@astrojs/node': '1' } })).toHaveLength(1)
  })

  it('bans on-demand rendering in sources', () => {
    expect(checkSource('a.astro', 'export const prerender = false')).toHaveLength(1)
    expect(checkSource('a.astro', 'Astro.cookies.get("x")')).toHaveLength(1)
    expect(checkSource('a.astro', '<X server:defer />')).toHaveLength(1)
    expect(checkSource('a.astro', 'const x = Astro.request.headers')).toHaveLength(1)
    expect(checkSource('a.ts', 'export const prerender = true')).toEqual([])
  })

  it('bans server entries in dist but allows browser workers', () => {
    expect(checkDistPaths(['index.html', 'sw/remote-fetch.js', '_astro/opfs-worker.js'])).toEqual([])
    expect(checkDistPaths(['server/entry.mjs', '_worker.js', 'functions/a.js', '_routes.json'])).toHaveLength(4)
  })

  it('passes on this package', () => {
    expect(runGuard(process.cwd())).toEqual([])
    expect(walk('does-not-exist')).toEqual([])
  })
})
