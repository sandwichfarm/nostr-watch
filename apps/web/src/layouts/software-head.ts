// Client behaviour of the software page's version bar (mockups js/pages/software-item.js: "click a version to
// filter deployments"): a segment (`[data-version-seg]`, role=button) toggles a filter on the deployments table's
// rows (`tr[data-version]`). The "older" segment (`data-older`) keeps every version the other segments don't
// name. A second click on the pressed segment, or Escape on it, clears the filter.
// One delegated listener pair for the document, so it survives client-router swaps without re-binding.

let installed = false

const segs = (bar: Element) => [...bar.querySelectorAll<HTMLElement>('[data-version-seg]')]

/** Apply the bar's pressed segment (or none) to the deployments table. */
export function applyVersionFilter(bar: Element, pressed: HTMLElement | null): void {
  const all = segs(bar)
  const named = new Set(all.filter((s) => !('older' in s.dataset)).map((s) => s.dataset.versionSeg ?? ''))
  for (const s of all) s.setAttribute('aria-pressed', String(s === pressed))
  const table = document.getElementById(bar.getAttribute('aria-controls') ?? '')
  if (!table) return
  for (const tr of table.querySelectorAll<HTMLTableRowElement>('tbody tr[data-version]')) {
    const v = tr.dataset.version ?? ''
    tr.hidden = pressed
      ? 'older' in pressed.dataset
        ? named.has(v)
        : v !== pressed.dataset.versionSeg
      : false
  }
}

function toggle(seg: HTMLElement): void {
  const bar = seg.closest('[data-version-bar]')
  if (!bar) return
  applyVersionFilter(bar, seg.getAttribute('aria-pressed') === 'true' ? null : seg)
}

export function onVersionClick(e: Event): void {
  const seg = (e.target as Element | null)?.closest?.<HTMLElement>('[data-version-seg]')
  if (seg) toggle(seg)
}

export function onVersionKey(e: KeyboardEvent): void {
  const seg = (e.target as Element | null)?.closest?.<HTMLElement>('[data-version-seg]')
  if (!seg) return
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    toggle(seg)
  } else if (e.key === 'Escape' && seg.getAttribute('aria-pressed') === 'true') {
    toggle(seg)
  }
}

export function installSoftwareHead(): void {
  if (installed) return
  installed = true
  document.addEventListener('click', onVersionClick)
  document.addEventListener('keydown', onVersionKey)
}
