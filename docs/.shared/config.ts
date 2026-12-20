/**
 * One VitePress config for the three docs suites (guide, dev, protocol). A suite passes only its id,
 * titles and search label; everything else (theme, SEO, Markdown rules) is shared, so the suites
 * can't drift apart.
 *
 * Every page gets a canonical URL, Open Graph tags and JSON-LD here. scripts/build.mjs writes the
 * Markdown twins, llms.txt, llms-full.txt and the sitemaps after the suites are built.
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, type DefaultTheme, type HeadConfig } from 'vitepress'
import { markdownRules } from './markdown'
import { shikiDark, shikiLight } from './shiki'
import { ORIGIN, REPO, APP, SUITES, type SuiteId } from './suites'

export { ORIGIN, REPO, APP, SUITES }

const docsDir = join(dirname(fileURLToPath(import.meta.url)), '..')

interface SidebarGroup { text: string; items: { text: string; link: string }[] }

const frontmatterOf = (file: string): Record<string, string> => {
  if (!existsSync(file)) return {}
  const m = /^---\n([\s\S]*?)\n---/.exec(readFileSync(file, 'utf8'))
  const out: Record<string, string> = {}
  for (const line of m?.[1].split('\n') ?? []) {
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line)
    if (kv) out[kv[1]] = kv[2].trim().replace(/^(["'])(.*)\1$/, '$2')
  }
  return out
}

/** `data/freshness.md` → `data/freshness.html`; `toolbox/index.md` → `toolbox/`. */
export const pagePath = (rel: string) => rel.replace(/(^|\/)index\.md$/, '$1').replace(/\.md$/, '.html')

export function suiteConfig(id: SuiteId) {
  const suite = SUITES[id]
  const base = `/${id}/`
  const srcDir = join(docsDir, id)
  const sidebar: SidebarGroup[] = JSON.parse(readFileSync(join(srcDir, 'sidebar.json'), 'utf8'))
  const url = (rel: string) => `${ORIGIN}${base}${pagePath(rel)}`
  const sectionOf = (rel: string) => {
    const slug = rel.replace(/\.md$/, '').replace(/(^|\/)index$/, '$1')
    for (const g of sidebar) for (const it of g.items) {
      const link = it.link.replace(/^\//, '').replace(/\.html$/, '')
      if (link === slug || `${link}/` === slug) return g.text
    }
    return ''
  }

  const jsonLd = (rel: string, title: string, description: string) => {
    const pageUrl = url(rel)
    const home = rel === 'index.md'
    const crumbs = [{ name: 'nostr.watch docs', item: `${ORIGIN}/` }, { name: suite.title, item: `${ORIGIN}${base}` }]
    const section = sectionOf(rel)
    if (!home && section) crumbs.push({ name: section, item: `${ORIGIN}${base}` })
    if (!home) crumbs.push({ name: title, item: pageUrl })
    const site = { '@type': 'WebSite', '@id': `${ORIGIN}/#site`, name: 'nostr.watch docs', url: `${ORIGIN}/`, inLanguage: 'en' }
    const app = { '@type': 'WebApplication', '@id': `${APP}#app`, name: 'nostr.watch', url: APP, applicationCategory: 'UtilitiesApplication', operatingSystem: 'Web browser', codeRepository: REPO }
    const twin = pageUrl.replace(/\/$/, '/index.html').replace(/\.html$/, '.md')
    const page = home
      ? { '@type': 'WebPage', '@id': pageUrl, url: pageUrl, name: title, description, isPartOf: { '@id': site['@id'] }, about: { '@id': app['@id'] }, inLanguage: 'en' }
      : { '@type': 'TechArticle', '@id': pageUrl, url: pageUrl, headline: title, description, isPartOf: { '@id': site['@id'] }, about: { '@id': app['@id'] }, inLanguage: 'en', audience: { '@type': 'Audience', audienceType: suite.audience }, encoding: { '@type': 'MediaObject', encodingFormat: 'text/markdown', contentUrl: twin } }
    const graph = [page, { '@type': 'BreadcrumbList', itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: c.item })) }, site, app]
    return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c')
  }

  return defineConfig({
    base,
    lang: 'en',
    title: suite.title,
    titleTemplate: `:title · ${suite.title}`,
    description: suite.description,
    srcDir,
    outDir: `../dist/${id}`,
    cacheDir: `../.cache/${id}`,
    srcExclude: ['README.md', 'sidebar.json'],
    // The static host serves foo.html, not foo.
    cleanUrls: false,
    appearance: true,
    lastUpdated: false,
    // scripts/check.mjs checks every link after the build, across all three suites, and reports all
    // problems at once; VitePress would stop at the first dead link in one suite.
    ignoreDeadLinks: true,
    metaChunk: true,
    head: [
      ['link', { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }],
      ['meta', { name: 'theme-color', content: '#0b0c0e' }],
      ['meta', { property: 'og:site_name', content: 'nostr.watch docs' }],
      ['meta', { property: 'og:image', content: 'https://nostr.watch/og-card.png' }],
      ['meta', { name: 'twitter:card', content: 'summary_large_image' }],
      ['link', { rel: 'alternate', type: 'text/plain', href: `${base}llms.txt`, title: 'llms.txt' }],
      ['link', { rel: 'sitemap', type: 'application/xml', href: `${base}sitemap.xml` }],
      ['script', {}, `document.documentElement.dataset.suite=${JSON.stringify(id)}`],
    ],
    markdown: {
      theme: { light: shikiLight, dark: shikiDark },
      image: { lazyLoading: true },
      config: (md) => markdownRules(md, { suite: id, docsDir }),
    },
    vite: {
      server: { fs: { allow: [docsDir, join(docsDir, '..', 'node_modules')] } },
    },
    themeConfig: {
      siteTitle: false,
      logoLink: { link: '/', target: '_self', rel: '' },
      nav: [{ text: 'nostr.watch ↗', link: APP }],
      sidebar: sidebar as DefaultTheme.SidebarItem[],
      outline: { level: [2, 2], label: 'On this page' },
      search: {
        provider: 'local',
        options: {
          translations: {
            button: { buttonText: suite.search, buttonAriaLabel: suite.search },
            modal: { displayDetails: 'Show details', resetButtonTitle: 'Clear', backButtonTitle: 'Close', noResultsText: 'Nothing found for', footer: { selectText: 'open', navigateText: 'move', closeText: 'close' } },
          },
        },
      },
      externalLinkIcon: false,
      docFooter: { prev: false, next: false },
      darkModeSwitchLabel: 'Theme',
      lightModeSwitchTitle: 'Switch to light',
      darkModeSwitchTitle: 'Switch to dark',
      sidebarMenuLabel: 'Pages',
      returnToTopLabel: 'Back to top',
      // Read by the theme's header, crumbs and status bar.
      nw: { suite: id, badge: suite.badge, origin: ORIGIN, repo: REPO, app: APP, sections: sidebar.map((g) => ({ text: g.text, links: g.items.map((i) => i.link) })) },
    } as DefaultTheme.Config & { nw: unknown },
    transformPageData(pageData) {
      // The guide reads top to bottom: no outline column (as in the approved design).
      if (id === 'guide' && pageData.frontmatter.aside === undefined) pageData.frontmatter.aside = false
    },
    transformHtml(html) {
      return html.replace('<html lang="en"', `<html lang="en" data-suite="${id}"`)
    },
    transformHead({ pageData }) {
      if (pageData.isNotFound) return [['meta', { name: 'robots', content: 'noindex' }]]
      const rel = pageData.relativePath
      const title = String(pageData.frontmatter.title || pageData.title || suite.title)
      const description = String(pageData.frontmatter.description || pageData.description || suite.description)
      const twin = url(rel).replace(/\/$/, '/index.html').replace(/\.html$/, '.md')
      const head: HeadConfig[] = [
        ['link', { rel: 'canonical', href: url(rel) }],
        ['link', { rel: 'alternate', type: 'text/markdown', href: twin, title: 'This page as Markdown' }],
        ['meta', { property: 'og:type', content: rel === 'index.md' ? 'website' : 'article' }],
        ['meta', { property: 'og:url', content: url(rel) }],
        ['meta', { property: 'og:title', content: `${title} · ${suite.title}` }],
        ['meta', { property: 'og:description', content: description }],
        ['script', { type: 'application/ld+json' }, jsonLd(rel, title, description)],
      ]
      return head
    },
  })
}

export { frontmatterOf, docsDir }
