// Astro replaces <html>'s attributes with the new document's on a soft navigation, and the new document has
// none of the pre-paint prefs (data-motion, data-scheme, …: the head script only runs on hard loads).
// Snapshot them before the swap; the returned function puts back any the swap removed.
// The visitor's prefs own these: the pre-swap value wins over the new document's markup default (data-skin,
// data-display, data-relay-colors are in the markup so a no-JS page has them), and an absent one stays absent.
const PREF_ATTRS = [
  'data-skin',
  'data-display',
  'data-relay-colors',
  'data-scan',
  'data-font',
  'data-density',
  'data-scale',
]
export function keepRootAttrs(root: HTMLElement): () => void {
  const keep = Array.from(root.attributes)
    .filter((a) => a.name.startsWith('data-') && !a.name.startsWith('data-astro'))
    .map((a) => [a.name, a.value] as const)
  return () => {
    for (const [n, v] of keep) if (!root.hasAttribute(n) || PREF_ATTRS.includes(n)) root.setAttribute(n, v)
    for (const n of PREF_ATTRS) if (!keep.some(([k]) => k === n)) root.removeAttribute(n)
  }
}

type SwapEvent = Event & { swap?: () => void; newDocument?: Document }

/** The stylesheets the prefs load on demand (styles/skins.ts and the head script): skin, body font, heading face. */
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

/** Wrap `event.swap` so the kept attributes survive it (used when the choreography router isn't loaded yet). */
export function carryRootAttrs(ev: Event, root: HTMLElement = document.documentElement): void {
  const e = ev as SwapEvent
  if (!e.swap) return
  const head = root.ownerDocument.head
  if (head) keepPrefLinks(head, e.newDocument)
  const restore = keepRootAttrs(root)
  const orig = e.swap
  e.swap = () => {
    orig()
    restore()
  }
}
