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

export interface PageMeta {
  title: string
  description: string
  path: string
  noindex?: boolean
  jsonld?: Record<string, unknown> | Record<string, unknown>[]
}

export function websiteLd(site: string, name: string) {
  return { '@context': 'https://schema.org', '@type': 'WebSite', name, url: canonical(site, '/') }
}

export function datasetLd(site: string, name: string, description: string, path: string, modified: number) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Dataset',
    name,
    description,
    url: canonical(site, path),
    dateModified: new Date(modified * 1000).toISOString(),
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
