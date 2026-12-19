#!/usr/bin/env node
// Performance budgets (plan: performance.md, M10.4). For each budgeted page, gzip its HTML and everything it
// loads up front: <script src> entries plus their *static* import graph, and <link rel=stylesheet>. Dynamic
// `import()` chunks are lazy by design and not counted. Prints a markdown table and exits 1 on any overrun.
// Usage: node scripts/budget.mjs [distDir]
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, posix } from 'node:path'
import { gzipSync } from 'node:zlib'

const KB = 1024
/** route → limits in gzipped bytes. `css: null` = shared stylesheet, reported but budgeted on the home row. */
export const BUDGETS = [
  { name: 'Home', route: '/', html: 30 * KB, js: 35 * KB, css: 14 * KB },
  { name: 'Relay section page', route: 'relay-section', html: 25 * KB, js: 25 * KB, css: null },
  { name: '/relays/', route: '/relays/', html: 60 * KB, js: 70 * KB, css: null },
  // Prose pages sit at the client-transition floor: Astro's ClientRouter (~5.7 KB gz, required for page transitions)
  // plus ~2.9 KB of navigation glue that must run synchronously (shell stub + attribute carry, morph + status-bar
  // trigger, idle island loader + Vite preload helper). Everything else is deferred. Below ~9 KB means no transitions.
  { name: 'Prose (about)', route: '/about/', html: 15 * KB, js: 9 * KB, css: null },
]

/**
 * Chunks that must never be on a page's critical path (lazy-boundary rule), matched by emitted file name, plus the
 * Kehto host: the napplet shell frame's entry chunk, loaded only inside the slot iframe.
 * Each rule must match at least one file (positive control), or the check would pass vacuously.
 */
export function lazyOnly(dist) {
  const astro = existsSync(join(dist, '_astro'))
    ? readdirSync(join(dist, '_astro')).map((f) => `/_astro/${f}`)
    : []
  const byName = (re) => astro.filter((u) => re.test(u.slice(8)))
  const shell = join(dist, 'napplets/shell/index.html')
  // the shell frame's entry chunk holds Kehto; the small libs it shares with pages (nostr pointers etc.) don't count
  const kehto = existsSync(shell) ? entryAssets(readFileSync(shell, 'utf8')).scripts : []
  return [
    { name: 'GSAP', files: byName(/^gsap\./) },
    { name: 'sqlite-wasm', files: byName(/^sqlite3|sqlite\.worker/) },
    { name: 'workers (auditor, schemata, storage)', files: byName(/\.worker-/) },
    { name: 'Kehto host', files: kehto },
    // the loading graphic between pages: fetched only when a navigation is late (motion/loader)
    { name: 'loading graphic (three.js)', files: byName(/^loader-gl\./) },
    { name: 'loading graphic scenes', files: byName(/^loader-(hairlines|fluid|minimal)\./) },
  ]
}

const gz = (buf) => gzipSync(buf, { level: 9 }).length

/** Static import specifiers in an ES module (minified or not); `import(` is excluded by construction. */
export function staticImports(code) {
  const out = new Set()
  const re = /\b(?:import|export)\s*(?:[^"'();]*?\bfrom\s*)?["'](\.{1,2}\/[^"']+|\/[^"']+)["']/g
  for (const m of code.matchAll(re)) out.add(m[1])
  return [...out]
}

export function entryAssets(html) {
  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"[^>]*>/g)].map((m) => m[1])
  const styles = [...html.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g)].map((m) => m[1])
  return {
    scripts: scripts.filter((s) => s.startsWith('/')),
    styles: styles.filter((s) => s.startsWith('/')),
  }
}

/** Resolve a page's initial module graph: url paths (absolute, site-rooted) of every JS file loaded at start. */
export function moduleGraph(dist, entries) {
  const seen = new Set()
  const stack = [...entries]
  while (stack.length) {
    const url = stack.pop()
    if (seen.has(url)) continue
    const file = join(dist, url)
    if (!existsSync(file)) continue
    seen.add(url)
    for (const spec of staticImports(readFileSync(file, 'utf8')))
      stack.push(spec.startsWith('/') ? spec : posix.join(posix.dirname(url), spec))
  }
  return [...seen]
}

/** First relay section page in the build (/relays/<proto>/<host>/index.html). */
export function firstRelayPage(dist) {
  const root = join(dist, 'relays')
  for (const proto of ['wss', 'ws']) {
    const dir = join(root, proto)
    if (!existsSync(dir)) continue
    for (const host of readdirSync(dir).sort()) {
      const f = join(dir, host, 'index.html')
      if (!existsSync(f) || !statSync(join(dir, host)).isDirectory()) continue
      const html = readFileSync(f, 'utf8')
      // skip redirect stubs: a real section page loads scripts
      if (!/http-equiv="refresh"/.test(html) && entryAssets(html).scripts.length)
        return `/relays/${proto}/${host}/`
    }
  }
  return null
}

export function measure(dist, route) {
  const html = readFileSync(join(dist, route, 'index.html'))
  const { scripts, styles } = entryAssets(html.toString('utf8'))
  const graph = moduleGraph(dist, scripts)
  const sum = (urls) => urls.reduce((n, u) => n + gz(readFileSync(join(dist, u))), 0)
  const shared = new Set(graph)
  const lazyHits = lazyOnly(dist).filter((l) => l.files.some((u) => shared.has(u)))
  return {
    html: gz(html),
    js: sum(graph),
    css: sum(styles.filter((u) => existsSync(join(dist, u)))),
    modules: graph,
    lazyHits: lazyHits.map((l) => l.name),
  }
}

export function run(dist = 'dist') {
  const rows = []
  let failed = false
  const empty = lazyOnly(dist).filter((l) => !l.files.length)
  if (empty.length) {
    console.error(`budget: lazy-only rules match nothing (${empty.map((l) => l.name).join(', ')})`)
    failed = true
  }
  for (const b of BUDGETS) {
    const route = b.route === 'relay-section' ? firstRelayPage(dist) : b.route
    if (!route || !existsSync(join(dist, route, 'index.html'))) {
      rows.push({ ...b, route: route ?? b.route, missing: true })
      failed = true
      continue
    }
    const m = measure(dist, route)
    const over = {
      html: m.html > b.html,
      js: m.js > b.js,
      css: b.css !== null && m.css > b.css,
      lazy: m.lazyHits.length > 0,
    }
    if (over.html || over.js || over.css || over.lazy) failed = true
    rows.push({ ...b, route, m, over })
  }
  return { rows, failed }
}

const k = (n) => `${(n / KB).toFixed(1)} KB`
const cell = (v, lim, over) => `${k(v)} / ${lim === null ? 'shared' : k(lim)}${over ? ' ❌' : ''}`

export function table({ rows }) {
  const lines = [
    '| Page | Route | HTML gz | JS on load gz | CSS gz | Lazy-only on load |',
    '|---|---|---|---|---|---|',
  ]
  for (const r of rows) {
    if (r.missing) {
      lines.push(`| ${r.name} | ${r.route} | missing ❌ | | | |`)
      continue
    }
    lines.push(
      `| ${r.name} | \`${r.route}\` | ${cell(r.m.html, r.html, r.over.html)} | ${cell(r.m.js, r.js, r.over.js)} | ${cell(r.m.css, r.css, r.over.css)} | ${r.m.lazyHits.join(', ') || 'none'}${r.over.lazy ? ' ❌' : ''} |`,
    )
  }
  return lines.join('\n')
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dist = process.argv[2] ?? 'dist'
  if (!existsSync(dist)) {
    console.error(`budget: ${dist}/ not found; run pnpm build first`)
    process.exit(1)
  }
  const result = run(dist)
  console.log(table(result))
  if (result.failed) {
    console.error('\nbudget: over budget (see ❌ above)')
    process.exit(1)
  }
  console.log('\nbudget: ok')
}
