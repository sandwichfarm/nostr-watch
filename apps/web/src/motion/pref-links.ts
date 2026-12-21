// The stylesheets the prefs load on demand (styles/skins.ts and the head script): skin, body font, heading face.
// Only the choreography router imports this, so it stays off every page's initial module graph (scripts/budget.mjs).
const PREF_LINKS = 'link[data-skin-css], link[data-font-css], link[data-display-css]'

/**
 * Astro's head swap removes every stylesheet the new document lacks, and no page's markup has the lazily loaded
 * pref sheets: the skin would keep its data-skin but lose its CSS, and fall back to the default look. Give the
 * incoming head a twin of each (same href), which Astro takes for "already on the page": it drops the twin and
 * leaves the live link alone, so nothing is fetched or parsed again.
 */
export function keepPrefLinks(head: HTMLHeadElement, next: Document | undefined): void {
  if (!next?.head) return
  const has = new Set(
    Array.from(next.head.querySelectorAll('link[rel="stylesheet"]'), (l) => l.getAttribute('href')),
  )
  for (const el of head.querySelectorAll<HTMLLinkElement>(PREF_LINKS)) {
    const href = el.getAttribute('href')
    if (!href || has.has(href)) continue
    has.add(href)
    const twin = next.createElement('link')
    twin.rel = 'stylesheet'
    twin.setAttribute('href', href)
    next.head.append(twin)
  }
}
