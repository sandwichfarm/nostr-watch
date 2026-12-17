// Module boundary check (plan layout.md). Regex over import specifiers; no lint dependency.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { walk } from './static-guard.mjs'

// module -> forbidden import targets (module dirs under src/, or bare packages)
export const RULES = {
  domain: ['svelte', 'astro', 'runtime', 'sources', 'ui', 'islands', 'prefs', 'motion', 'snapshot'],
  table: ['svelte', 'astro', 'runtime', 'sources', 'ui', 'islands', 'snapshot'],
  prefs: ['ui', 'runtime', 'sources', 'islands'],
  sources: ['ui', 'islands'],
  runtime: ['ui', 'sources', 'islands'],
  motion: ['sources', 'runtime'],
  ui: ['sources', 'runtime', 'snapshot'],
  islands: ['snapshot'],
  config: ['ui', 'islands', 'runtime', 'sources'],
  security: ['ui', 'islands', 'runtime', 'sources'],
}
const DOM_FREE = new Set(['domain', 'table'])
const DOM_GLOBALS = /\b(document|window|localStorage|navigator)\./

const IMPORT_RE =
  /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|^\s*import\s*['"]([^'"]+)['"]/gm

export function moduleOf(file) {
  const m = file.match(/^src\/([^/]+)\//)
  return m ? m[1] : null
}

/** Resolve a specifier to a target module name (src/<mod>) or a bare package name. */
export function targetOf(file, spec) {
  if (spec.startsWith('.')) {
    const parts = file.split('/').slice(0, -1)
    for (const seg of spec.split('/')) {
      if (seg === '..') parts.pop()
      else if (seg !== '.') parts.push(seg)
    }
    return parts[0] === 'src' ? parts[1] : null
  }
  if (spec.startsWith('@/')) return spec.slice(2).split('/')[0]
  return spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]
}

export function checkFile(file, src) {
  const mod = moduleOf(file)
  if (!mod || !RULES[mod] || /\.test\.ts$/.test(file)) return []
  const errs = []
  for (const m of src.matchAll(IMPORT_RE)) {
    const spec = m[1] ?? m[2] ?? m[3]
    const target = targetOf(file, spec)
    if (target && target !== mod && RULES[mod].includes(target))
      errs.push(`${file}: ${mod}/ must not import ${target} ("${spec}")`)
  }
  if (DOM_FREE.has(mod) && DOM_GLOBALS.test(src)) errs.push(`${file}: ${mod}/ must not use DOM globals`)
  return errs
}

export function checkTree(appDir) {
  return walk(join(appDir, 'src'))
    .filter((f) => /\.(ts|svelte|astro)$/.test(f))
    .flatMap((f) => checkFile(`src/${f}`, readFileSync(join(appDir, 'src', f), 'utf8')))
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const errs = checkTree(process.cwd())
  if (errs.length) {
    console.error(`boundary check failed:\n  ${errs.join('\n  ')}`)
    process.exit(1)
  }
  console.log('boundary check: ok')
}
