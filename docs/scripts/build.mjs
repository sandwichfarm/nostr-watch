#!/usr/bin/env node
// Builds docs.nostr.watch into docs/dist:
//   /            the portal (docs/portal), llms.txt, robots.txt, sitemap.xml (an index), build-id.txt
//   /guide/      the user guide         (VitePress, docs/guide)
//   /dev/        the developer docs     (VitePress, docs/dev)
//   /protocol/   the NIP-66 reference   (VitePress, docs/protocol)
// Every page gets a Markdown twin next to its HTML (foo.html → foo.md), and every suite an
// llms.txt, llms-full.txt and sitemap.xml. Run `node docs/scripts/check.mjs` afterwards.
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const docs = join(dirname(fileURLToPath(import.meta.url)), '..')
const repo = join(docs, '..')
const dist = join(docs, 'dist')
const ORIGIN = 'https://docs.nostr.watch'
const REPO = 'https://github.com/sandwichfarm/nostr-watch'
const SUITES = {
  guide: { title: 'nostr.watch guide', about: 'For people who use a Nostr app: find, check and choose relays, and fix missing posts.' },
  dev: { title: 'nostr.watch developers', about: 'For developers: read NIP-66 relay data with applesauce, call the REST API or the CVM server, use the relay toolbox libraries, and run monitors.' },
  protocol: { title: 'NIP-66 protocol', about: 'For protocol implementers: every NIP-66 kind and tag, marked as specified by the NIP, observed in live events, or a nostr.watch extension.' },
}

const sha = process.env.GITHUB_SHA || (() => {
  try { return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: docs, encoding: 'utf8' }).trim() } catch { return 'local' }
})()

// docs/dist is generated: start empty so pages removed from the sources don't linger.
if (!dist.endsWith(`${sep}docs${sep}dist`)) throw new Error(`refusing to clear ${dist}`)
rmSync(dist, { recursive: true, force: true })

// One process per suite: VitePress caches its Markdown renderer (and with it the base path) per process.
const vitepress = join(repo, 'node_modules/vitepress/bin/vitepress.js')
for (const suite of Object.keys(SUITES)) {
  console.log(`\n▸ building ${suite}`)
  execFileSync(process.execPath, [vitepress, 'build', join('docs', suite)], { cwd: repo, stdio: 'inherit' })
}

// ---------------------------------------------------------------- Markdown twins, llms.txt, sitemaps
const frontmatter = (src) => {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(src)
  const data = {}
  for (const line of m?.[1].split('\n') ?? []) {
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line)
    if (kv) data[kv[1]] = kv[2].trim().replace(/^(["'])(.*)\1$/, '$2')
  }
  return { data, fm: m?.[0] ?? '', body: m ? src.slice(m[0].length) : src }
}
const walk = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f)
  if (f.startsWith('.') || f === 'public' || f === 'node_modules') return []
  return statSync(p).isDirectory() ? walk(p) : f.endsWith('.md') && f !== 'README.md' ? [p] : []
})
/** `data/freshness.md` → `data/freshness.html`; `toolbox/index.md` → `toolbox/`. */
const pagePath = (rel) => rel.replace(/(^|\/)index\.md$/, '$1').replace(/\.md$/, '.html')

/** A docs.nostr.watch page link in a twin points at that page's twin. */
const twinOf = (url) => {
  const u = new URL(url)
  let p = u.pathname
  if (/\.(md|txt|xml|json|png|svg|webp|jpe?g|gif)$/i.test(p)) return url
  if (/^\/(guide|dev|protocol)$/.test(p)) p += '/'
  if (p.endsWith('/')) p += 'index.md'
  else if (p.endsWith('.html')) p = p.replace(/\.html$/, '.md')
  else if (existsSync(join(docs, `${p}.md`)) || !existsSync(join(docs, p, 'index.md'))) p += '.md'
  else p += '/index.md'
  return `${ORIGIN}${p}${u.search}${u.hash}`
}

const suitePages = {}
for (const [suite, meta] of Object.entries(SUITES)) {
  const src = join(docs, suite)
  const out = join(dist, suite)
  const sidebar = JSON.parse(readFileSync(join(src, 'sidebar.json'), 'utf8'))
  const sectionOf = (rel) => {
    const slug = rel.replace(/\.md$/, '').replace(/(^|\/)index$/, '$1')
    for (const g of sidebar) for (const it of g.items) {
      const link = it.link.replace(/^\//, '')
      if (link === slug || `${link}/` === slug) return g.text
    }
    return ''
  }
  /** Remove HTML comments, repeating until none are left. */
  const stripComments = (text) => {
    let prev
    do { prev = text; text = text.replace(/<!--[\s\S]*?-->\n?/g, '') } while (text !== prev)
    return text
  }
  const pages = walk(src).map((file) => {
    const rel = relative(src, file).split(sep).join('/')
    const raw = readFileSync(file, 'utf8')
    const { data, fm, body } = frontmatter(raw)
    const url = `${ORIGIN}/${suite}/${pagePath(rel)}`
    const md = stripComments(body)
      // images in the suite's public folder are served under the suite
      .replace(/(!\[[^\]]*\]\()\/(?!\/)/g, `$1${ORIGIN}/${suite}/`)
      .replace(/(\]\()(https:\/\/docs\.nostr\.watch\/[^)\s]*)/g, (_m, pre, u) => pre + twinOf(u))
    const head = fm ? fm.replace(/\n---\n?$/, `\nurl: ${url}\n---\n`) : `---\nurl: ${url}\n---\n`
    mkdirSync(dirname(join(out, rel)), { recursive: true })
    writeFileSync(join(out, rel), head + md)
    return { rel, url, md: `${ORIGIN}/${suite}/${rel}`, title: data.title || /^#\s+(.+)$/m.exec(body)?.[1] || meta.title, description: data.description || '', body: md.trim(), section: sectionOf(rel) }
  })
  // Sidebar order first, then anything not in the sidebar.
  const order = []
  for (const g of sidebar) for (const it of g.items) {
    const link = it.link.replace(/^\//, '')
    const p = pages.find((pg) => pg.rel === `${link}.md` || pg.rel === `${link}index.md` || pg.rel === `${link}/index.md` || (link === '' && pg.rel === 'index.md'))
    if (p && !order.includes(p)) order.push(p)
  }
  const ordered = [...order, ...pages.filter((p) => !order.includes(p)).sort((a, b) => a.rel.localeCompare(b.rel))]
  suitePages[suite] = ordered

  const sections = new Map()
  for (const p of ordered) {
    const s = p.section || 'More'
    sections.set(s, [...(sections.get(s) ?? []), p])
  }
  const others = Object.keys(SUITES).filter((s) => s !== suite).map((s) => `${SUITES[s].title}: ${ORIGIN}/${s}/llms.txt`).join('; ')
  writeFileSync(join(out, 'llms.txt'), `# ${meta.title}\n\n> ${meta.about}\n\nEvery page below is Markdown. Its HTML page is the same URL ending in \`.html\` (or \`/\` for an \`index.md\`). The whole suite in one file: ${ORIGIN}/${suite}/llms-full.txt. The other suites: ${others}. The app: https://nostr.watch/ (it has its own https://nostr.watch/llms.txt).\n\n` +
    [...sections].map(([s, ps]) => `## ${s}\n\n${ps.map((p) => `- [${p.title}](${p.md}): ${p.description}`).join('\n')}\n`).join('\n'))
  writeFileSync(join(out, 'llms-full.txt'), `# ${meta.title}\n\n> ${meta.about}\n\n` + ordered.map((p) => `<page url="${p.url}" title="${p.title.replace(/"/g, '&quot;')}">\n\n${p.body}\n\n</page>`).join('\n\n') + '\n')
  writeFileSync(join(out, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${ordered.map((p) => `  <url><loc>${p.url}</loc></url>`).join('\n')}\n</urlset>\n`)
}

// ---------------------------------------------------------------- portal
const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'WebSite', '@id': `${ORIGIN}/#site`, name: 'nostr.watch docs', url: `${ORIGIN}/`, inLanguage: 'en', description: 'Documentation for nostr.watch: a guide for Nostr users, docs for developers, and the NIP-66 protocol reference.', hasPart: Object.entries(SUITES).map(([s, m]) => ({ '@type': 'WebSite', name: m.title, url: `${ORIGIN}/${s}/` })) },
    { '@type': 'WebApplication', '@id': 'https://nostr.watch/#app', name: 'nostr.watch', url: 'https://nostr.watch/', applicationCategory: 'UtilitiesApplication', operatingSystem: 'Web browser', codeRepository: REPO },
    { '@type': 'WebPage', '@id': `${ORIGIN}/`, url: `${ORIGIN}/`, name: 'nostr.watch docs', isPartOf: { '@id': `${ORIGIN}/#site` }, about: { '@id': 'https://nostr.watch/#app' } },
  ],
}
const portal = join(docs, 'portal')
writeFileSync(join(dist, 'index.html'), readFileSync(join(portal, 'index.html'), 'utf8').replace('{{JSONLD}}', JSON.stringify(jsonLd).replace(/</g, '\\u003c')))
for (const f of ['404.html', 'portal.css', 'portal.js']) copyFileSync(join(portal, f), join(dist, f))
copyFileSync(join(docs, '.shared/brand/favicon.svg'), join(dist, 'favicon.svg'))
mkdirSync(join(dist, 'fonts'), { recursive: true })
for (const f of readdirSync(join(docs, '.shared/theme/fonts'))) copyFileSync(join(docs, '.shared/theme/fonts', f), join(dist, 'fonts', f))

// ---------------------------------------------------------------- root files for agents and crawlers
const list = (pages) => pages.map((p) => `- [${p.title}](${p.md}): ${p.description}`).join('\n')
writeFileSync(join(dist, 'llms.txt'), `# nostr.watch docs

> Documentation for nostr.watch (https://nostr.watch/), which monitors Nostr relays with NIP-66, and for the libraries, API and protocol behind it.

There are three suites. Every page is listed as Markdown; its HTML page is the same URL ending in \`.html\` (or \`/\` for an \`index.md\`).

- Guide: ${ORIGIN}/guide/ (index: ${ORIGIN}/guide/llms.txt, all of it: ${ORIGIN}/guide/llms-full.txt)
- Developers: ${ORIGIN}/dev/ (index: ${ORIGIN}/dev/llms.txt, all of it: ${ORIGIN}/dev/llms-full.txt)
- Protocol: ${ORIGIN}/protocol/ (index: ${ORIGIN}/protocol/llms.txt, all of it: ${ORIGIN}/protocol/llms-full.txt)
- Source: ${REPO}

${Object.entries(SUITES).map(([s, m]) => `## ${m.title}\n\n${m.about}\n\n${list(suitePages[s])}\n`).join('\n')}`)
writeFileSync(join(dist, 'index.md'), `---
title: nostr.watch docs
description: Documentation for nostr.watch, a guide for Nostr users, docs for developers, and the NIP-66 protocol reference.
url: ${ORIGIN}/
---

# nostr.watch docs

- [Guide: find relays that work](${ORIGIN}/guide/index.md). ${SUITES.guide.about}
- [Developers: build with relay data](${ORIGIN}/dev/index.md). ${SUITES.dev.about}
- [Protocol: implement NIP-66](${ORIGIN}/protocol/index.md). ${SUITES.protocol.about}

For agents: ${ORIGIN}/llms.txt lists every page. Every page has a Markdown twin ending in \`.md\`.
`)
const BOTS = ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'Google-Extended', 'Googlebot', 'Bingbot', 'PerplexityBot', 'Perplexity-User', 'CCBot', 'Applebot', 'Applebot-Extended', 'DuckDuckBot', 'meta-externalagent', 'MistralAI-User']
writeFileSync(join(dist, 'robots.txt'), `# docs.nostr.watch welcomes search engines and AI agents.
# Markdown for every page: replace .html with .md in its URL, or start at ${ORIGIN}/llms.txt

${BOTS.map((b) => `User-agent: ${b}\nAllow: /\n`).join('\n')}
User-agent: *
Content-Signal: search=yes, ai-input=yes, ai-train=yes
Allow: /

Sitemap: ${ORIGIN}/sitemap.xml
`)
writeFileSync(join(dist, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap><loc>${ORIGIN}/sitemap-portal.xml</loc></sitemap>
${Object.keys(SUITES).map((s) => `  <sitemap><loc>${ORIGIN}/${s}/sitemap.xml</loc></sitemap>`).join('\n')}
</sitemapindex>
`)
writeFileSync(join(dist, 'sitemap-portal.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${ORIGIN}/</loc></url>\n</urlset>\n`)
writeFileSync(join(dist, 'build-id.txt'), `${sha}\n`)

for (const s of Object.keys(SUITES)) if (!existsSync(join(dist, s, 'index.html'))) throw new Error(`${s} did not build`)
console.log(`\nbuilt docs/dist for ${sha.slice(0, 7)}: ${Object.entries(suitePages).map(([s, p]) => `${p.length} ${s}`).join(', ')} pages`)
