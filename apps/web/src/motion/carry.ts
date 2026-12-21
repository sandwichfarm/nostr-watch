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

type SwapEvent = Event & { swap?: () => void }

/** Wrap `event.swap` so the kept attributes survive it (used when the choreography router isn't loaded yet). */
export function carryRootAttrs(ev: Event, root: HTMLElement = document.documentElement): void {
  const e = ev as SwapEvent
  if (!e.swap) return
  const restore = keepRootAttrs(root)
  const orig = e.swap
  e.swap = () => {
    orig()
    restore()
  }
}
