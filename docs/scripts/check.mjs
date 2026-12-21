#!/usr/bin/env node
// Checks the built docs (docs/dist) after `node docs/scripts/build.mjs`. It fails on:
//   - a page without a title or description, or without exactly one <h1>
//   - a broken link inside a suite or across suites, or an anchor with no matching id
//   - a missing image, or alt text under 12 characters
//   - a https://docs.nostr.watch link that this build doesn't have
//   - an HTML page without its Markdown twin
//   - the static host's provider named anywhere in dist
// VitePress's own dead-link check is off (docs/.shared/config.ts), so this is the one link gate:
// it reports every problem in one run.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const docs = join(dirname(fileURLToPath(import.meta.url)), '..')
const dist = join(docs, 'dist')
const ORIGIN = 'https://docs.nostr.watch'
if (!existsSync(join(dist, 'index.html'))) {
  console.error('docs/dist is missing: run `pnpm docs:build` first')
  process.exit(2)
}

const problems = new Map()
const fail = (where, what) => {
  const list = problems.get(where) ?? new Set()
  list.add(what)
  problems.set(where, list)
}
const walk = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f)
  return statSync(p).isDirectory() ? walk(p) : [p]
})
const files = walk(dist)
const rel = (f) => relative(dist, f).split(sep).join('/')
const decode = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

/** The text with every <script>…</script> element cut out, found by a case-insensitive scan. */
const withoutScripts = (html) => {
  const lower = html.toLowerCase()
  let out = ''
  let at = 0
  for (;;) {
    const open = lower.indexOf('<script', at)
    if (open < 0) return out + html.slice(at)
    out += html.slice(at, open)
    const close = lower.indexOf('</script', open)
    if (close < 0) return out
    const end = lower.indexOf('>', close)
    if (end < 0) return out
    at = end + 1
  }
}

/** The file a site path serves, or null. `/guide/` serves `/guide/index.html`. */
const resolvePath = (pathname) => {
  let p
  try { p = join(dist, decodeURIComponent(pathname)) } catch { return null }
  if (pathname.endsWith('/')) return existsSync(join(p, 'index.html')) ? join(p, 'index.html') : null
  return existsSync(p) && statSync(p).isFile() ? p : null
}
const ids = new Map()
const idsOf = (file) => {
  if (!ids.has(file)) ids.set(file, new Set([...readFileSync(file, 'utf8').matchAll(/\sid="([^"]+)"/g)].map((m) => decode(m[1]))))
  return ids.get(file)
}
/** Checks one link from `page` (a dist file). Returns nothing; records problems. */
const checkLink = (page, raw, kind = 'link') => {
  const href = decode(raw.trim())
  if (!href || /^(mailto:|tel:|javascript:|data:)/i.test(href)) return
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) && !href.startsWith(`${ORIGIN}/`) && href !== ORIGIN) return
  const base = `${ORIGIN}/${rel(page)}`
  let url
  try { url = new URL(href, base) } catch { return fail(rel(page), `${kind} ${href} is not a valid URL`) }
  if (url.origin !== ORIGIN) return
  const pathname = url.pathname
  const target = pathname === `/${rel(page)}` ? page : resolvePath(pathname)
  if (!target) return fail(rel(page), `${kind} ${href} does not resolve in this build`)
  const hash = url.hash.replace(/^#/, '')
  if (!hash || !target.endsWith('.html') || /^(light|dark)$/.test(hash)) return
  if (!idsOf(target).has(decodeURIComponent(hash))) fail(rel(page), `${kind} ${href}: ${rel(target)} has no id "${decodeURIComponent(hash)}"`)
}

// ---------------------------------------------------------------- HTML pages
const html = files.filter((f) => f.endsWith('.html'))
for (const file of html) {
  const r = rel(file)
  if (/(^|\/)404\.html$/.test(r)) continue
  const src = readFileSync(file, 'utf8')
  if (!/<title>[^<]+<\/title>/.test(src)) fail(r, 'no <title>')
  if (!/<meta name="description" content="[^"]{20,}"/.test(src)) fail(r, 'no meta description')
  const h1 = (src.match(/<h1[\s>]/g) ?? []).length
  if (h1 !== 1) fail(r, `has ${h1} <h1> elements, not 1`)
  const canonical = /<link rel="canonical" href="([^"]+)"/.exec(src)?.[1]
  const expected = `${ORIGIN}/${r.replace(/(^|\/)index\.html$/, '$1')}`
  if (canonical !== expected) fail(r, `canonical is ${canonical ?? 'missing'}, expected ${expected}`)
  if (!/<meta property="og:title"/.test(src)) fail(r, 'no Open Graph tags')
  const ld = [...src.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
  if (!ld.length) fail(r, 'no JSON-LD')
  for (const [, j] of ld) { try { JSON.parse(j) } catch { fail(r, 'JSON-LD does not parse') } }
  if (!existsSync(file.replace(/\.html$/, '.md'))) fail(r, `no Markdown twin ${r.replace(/\.html$/, '.md')}`)

  // Links, ignoring <head> (assets, canonical) and scripts.
  let body = src.replace(/<head>[\s\S]*?<\/head>/i, '')
  body = withoutScripts(body)
  for (const [, href] of body.matchAll(/<a\s[^>]*?href="([^"]*)"/g)) checkLink(file, href)
  for (const [tag] of body.matchAll(/<img\s[^>]*>/g)) {
    const srcAttr = /\ssrc="([^"]*)"/.exec(tag)?.[1] ?? ''
    const alt = decode(/\salt="([^"]*)"/.exec(tag)?.[1] ?? '')
    if (!srcAttr) { fail(r, 'image without src'); continue }
    checkLink(file, srcAttr.replace(/#(light|dark)$/, ''), 'image')
    if (alt.trim().length < 12) fail(r, `image ${srcAttr} needs alt text of 12 or more characters that says what it shows (has "${alt}")`)
  }
}

// ---------------------------------------------------------------- Markdown twins and agent files
for (const file of files.filter((f) => f.endsWith('.md'))) {
  const r = rel(file)
  const src = readFileSync(file, 'utf8')
  const fm = /^---\n([\s\S]*?)\n---/.exec(src)?.[1] ?? ''
  if (!/^title:\s*\S/m.test(fm)) fail(r, 'frontmatter has no title')
  const desc = /^description:\s*(.*)$/m.exec(fm)?.[1]?.trim()
  if (!desc) fail(r, 'frontmatter has no description')
  if (!existsSync(file.replace(/\.md$/, '.html'))) fail(r, 'twin without an HTML page')
  for (const [, url] of src.matchAll(/\]\((https:\/\/docs\.nostr\.watch[^)\s]*)\)/g)) checkLink(file, url.replace(/#.*$/, ''))
}
for (const f of ['llms.txt', 'guide/llms.txt', 'dev/llms.txt', 'protocol/llms.txt', 'guide/llms-full.txt', 'dev/llms-full.txt', 'protocol/llms-full.txt', 'robots.txt', 'sitemap.xml', 'sitemap-portal.xml', 'guide/sitemap.xml', 'dev/sitemap.xml', 'protocol/sitemap.xml', 'build-id.txt', 'index.md', 'favicon.svg', '404.html']) {
  const p = join(dist, f)
  if (!existsSync(p)) { fail(f, 'missing'); continue }
  if (!/\.(txt|xml)$/.test(f)) continue
  const text = readFileSync(p, 'utf8')
  const urls = [...text.matchAll(/\]\((https:\/\/docs\.nostr\.watch[^)\s]*)\)/g), ...text.matchAll(/<loc>([^<]+)<\/loc>/g), ...text.matchAll(/(?:^|\s)(https:\/\/docs\.nostr\.watch\/\S*?)[),.;]?(?=\s|$)/gm)].map((m) => m[1])
  for (const url of new Set(urls)) checkLink(p, url.replace(/#.*$/, ''))
}
const robots = existsSync(join(dist, 'robots.txt')) ? readFileSync(join(dist, 'robots.txt'), 'utf8') : ''
if (!robots.includes(`Sitemap: ${ORIGIN}/sitemap.xml`)) fail('robots.txt', 'no Sitemap line')

// ---------------------------------------------------------------- no provider names
// The names are stored encoded so that this file doesn't name the provider either.
const NAMES = ['YnVubnk=', 'Yi1jZG4='].map((b) => Buffer.from(b, 'base64').toString())
const named = new RegExp(NAMES.map((n) => n.replace(/[\\^$.*+?()[\]{}|-]/g, '\\$&')).join('|'), 'i')
for (const file of files) {
  const m = named.exec(readFileSync(file, 'latin1'))
  if (m) fail(rel(file), 'names the static host provider')
}

// ---------------------------------------------------------------- report
const pages = html.filter((f) => !/(^|\/)404\.html$/.test(rel(f))).length
if (problems.size) {
  let n = 0
  const lines = [...problems].sort(([a], [b]) => a.localeCompare(b)).map(([where, list]) => {
    n += list.size
    return `  ${where}\n${[...list].map((p) => `    ✗ ${p}`).join('\n')}`
  })
  console.error(`docs check: ${n} problem(s) in ${problems.size} file(s)\n${lines.join('\n')}`)
  process.exit(1)
}
console.log(`docs check: ${pages} pages, each with a title, description, one h1, canonical URL, JSON-LD and a Markdown twin; links, anchors and images resolve`)
