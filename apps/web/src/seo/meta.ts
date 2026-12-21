/** SEO helpers: canonical URLs and JSON-LD that is safe to inline in a <script type="application/ld+json">. */
export function canonical(site: string, path: string): string {
  const base = site.replace(/\/+$/, '')
  const p = path.startsWith('/') ? path : `/${path}`
  return `${base}${p}`
}

/** JSON for an inline script element: `<`, `>`, `&` and line separators are escaped so the text can't close the tag. */
export function safeJsonLd(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

/** A page's own social image (a site path): a relay's banner (large card) or icon (`small`: a summary card). */
export interface PageImage {
  src: string
  width: number
  height: number
  alt: string
  small?: boolean
}

export interface PageMeta {
  title: string
  description: string
  path: string
  noindex?: boolean
  image?: PageImage
  jsonld?: Record<string, unknown> | Record<string, unknown>[]
}

const CONTEXT = 'https://schema.org'
const orgId = (site: string) => canonical(site, '/#organization')

export function websiteLd(site: string, name: string) {
  return {
    '@context': CONTEXT,
    '@type': 'WebSite',
    '@id': canonical(site, '/#website'),
    name,
    alternateName: ['nostr watch', 'nostrwatch'],
    description: 'Live status, uptime and latency of nostr relays, from monitors around the world.',
    url: canonical(site, '/'),
    inLanguage: 'en',
    publisher: { '@id': orgId(site) },
  }
}

export function organizationLd(site: string, name: string) {
  return {
    '@context': CONTEXT,
    '@type': 'Organization',
    '@id': orgId(site),
    name,
    url: canonical(site, '/'),
    logo: canonical(site, '/icon-512.png'),
    sameAs: ['https://github.com/sandwichfarm/nostr-watch'],
  }
}

/** The visible breadcrumb of a page, as [label, path] from its section down to the page itself. */
export function breadcrumbLd(site: string, trail: [name: string, path: string][]) {
  return {
    '@context': CONTEXT,
    '@type': 'BreadcrumbList',
    itemListElement: trail.map(([name, path], i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name,
      item: canonical(site, path),
    })),
  }
}

export function datasetLd(site: string, name: string, description: string, path: string, modified: number) {
  return {
    '@context': CONTEXT,
    '@type': 'Dataset',
    name,
    description,
    url: canonical(site, path),
    dateModified: new Date(modified * 1000).toISOString(),
    keywords: ['nostr', 'nostr relays', 'relay status', 'relay uptime', 'relay latency', 'NIP-66'],
    isAccessibleForFree: true,
    creator: { '@id': orgId(site) },
    distribution: [
      {
        '@type': 'DataDownload',
        encodingFormat: 'application/json',
        contentUrl: canonical(site, `${path}data.json`),
      },
      {
        '@type': 'DataDownload',
        encodingFormat: 'text/markdown',
        contentUrl: canonical(site, `${path}index.md`),
      },
    ],
  }
}

/** Clamp free text from relays (NIP-11 names/descriptions) for meta tags. */
export function metaText(v: unknown, max = 160): string {
  if (typeof v !== 'string') return ''
  const s = v
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return s.length > max ? `${s.slice(0, max - 1)}…` : s
}
