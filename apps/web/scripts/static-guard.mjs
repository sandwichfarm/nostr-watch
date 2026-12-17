// Static-only guard (plan M0.4). Pure functions so they can be unit-tested; the dist test
// and CI call them on the real tree. The site must build to plain files that any static
// host can serve without a server.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const ADAPTERS = /@astrojs\/(node|vercel|netlify|cloudflare|deno)\b/
const SOURCE_BANS = [
  [/export\s+const\s+prerender\s*=\s*false/, 'prerender = false'],
  [/Astro\.request\.headers/, 'Astro.request.headers'],
  [/Astro\.cookies/, 'Astro.cookies'],
  [/server:defer/, 'server:defer'],
  [/output\s*:\s*['"](server|hybrid)['"]/, 'server output'],
]
// Host server-function conventions and Astro server entries. Browser workers
// (e.g. a sqlite worker or a service worker) are plain static assets and are allowed.
const DIST_BANS = [/^server\//, /^_worker\.js/, /^functions\//, /^_routes\.json$/, /(^|\/)entry\.mjs$/]

export function checkAstroConfig(src) {
  const errs = []
  if (!/output\s*:\s*['"]static['"]/.test(src)) errs.push("astro.config: output must be 'static'")
  if (/\badapter\s*:/.test(src)) errs.push('astro.config: adapters are not allowed')
  return errs
}

export function checkPackageJson(pkg) {
  const deps = { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.optionalDependencies }
  return Object.keys(deps)
    .filter((d) => ADAPTERS.test(d))
    .map((d) => `package.json: server adapter "${d}" is not allowed`)
}

export function checkSource(file, src) {
  return SOURCE_BANS.filter(([re]) => re.test(src)).map(([, what]) => `${file}: ${what} is not allowed`)
}

export function checkDistPaths(paths) {
  return paths
    .filter((p) => DIST_BANS.some((re) => re.test(p)))
    .map((p) => `dist/${p}: server output is not allowed`)
}

export function walk(dir, base = dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    return statSync(full).isDirectory() ? walk(full, base) : [relative(base, full).split('\\').join('/')]
  })
}

export function runGuard(appDir) {
  const errs = [
    ...checkAstroConfig(readFileSync(join(appDir, 'astro.config.mjs'), 'utf8')),
    ...checkPackageJson(JSON.parse(readFileSync(join(appDir, 'package.json'), 'utf8'))),
  ]
  for (const f of walk(join(appDir, 'src')).filter((f) => /\.(ts|astro|svelte|mjs|js)$/.test(f))) {
    errs.push(...checkSource(`src/${f}`, readFileSync(join(appDir, 'src', f), 'utf8')))
  }
  errs.push(...checkDistPaths(walk(join(appDir, 'dist'))))
  return errs
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const errs = runGuard(process.cwd())
  if (errs.length) {
    console.error(`static-only guard failed:\n  ${errs.join('\n  ')}`)
    process.exit(1)
  }
  console.log('static-only guard: ok')
}
