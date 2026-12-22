// Client behaviour of the software page's version bar: a version (`[data-version-seg]`, a button, or its segment of
// the bar) scopes the page to the relays that run it. That is the vitals, the map, hosting, countries and the
// deployments table; the hero and the source section are about the family and stay. The last segment, "older", is
// every version the others don't name. The same version again, "all versions" or Escape shows them all.
// The server draws the page for all of them and puts the text of every scope on the bar (`data-scopes`: all first,
// then the segments; domain/software-view.ts › SoftwareScope), so this only swaps text, widths and rows in place.
// The bar stays under the header (CSS sticky); `data-stuck` gives it an opaque ground while it is there.
// Delegated listeners on the document, installed once, so they survive client-router swaps without re-binding.
import type { ScopeBar, SoftwareScope } from '../domain/software-view.ts'

let installed = false

const segs = (bar: Element) => [...bar.querySelectorAll<HTMLElement>('[data-version-seg]')]
const slots = (name: string) => [...document.querySelectorAll<HTMLElement>(`[data-scope="${name}"]`)]
const setText = (name: string, value: string) => slots(name).forEach((el) => (el.textContent = value))

function scopesOf(bar: HTMLElement): SoftwareScope[] {
  try {
    return JSON.parse(bar.dataset.scopes ?? '[]') as SoftwareScope[]
  } catch {
    return []
  }
}

/** Show the page for one segment of the bar (its index), or for every version (null). */
export function applyVersion(bar: HTMLElement, picked: number | null): void {
  const all = segs(bar)
  all.forEach((s, i) => s.setAttribute('aria-pressed', String(i === picked)))
  for (const f of bar.querySelectorAll<HTMLElement>('[data-version-fill]'))
    f.toggleAttribute('data-on', Number(f.dataset.versionFill) === picked)
  bar.toggleAttribute('data-picked', picked !== null)
  const clear = bar.querySelector<HTMLButtonElement>('[data-version-clear]')
  if (clear) clear.disabled = picked === null

  const scope = scopesOf(bar)[picked === null ? 0 : picked + 1]
  if (scope) {
    for (const k of ['shown', 'of', 'located', 'listed'] as const) setText(k, scope[k])
    slots('vital').forEach((el, i) => (el.textContent = scope.vitals[i] ?? ''))
    for (const a of slots('href')) a.setAttribute('href', scope.href)
    for (const k of ['hosting', 'cc'] as const) slots(k).forEach((el) => drawBars(el, scope[k]))
  }
  scopeMap(bar, picked)
  scopeRows(picked, picked === null ? '' : (all[picked]?.dataset.versionSeg ?? ''))
}

/** A part of the family never has more hosts or countries than the family: its bars reuse the drawn rows. */
function drawBars(box: HTMLElement, bars: readonly ScopeBar[]): void {
  box.querySelectorAll<HTMLElement>('.hbar').forEach((row, i) => {
    const b = bars[i]
    row.toggleAttribute('data-spare', !b)
    row.querySelector('.lbl')!.textContent = b?.[0] ?? ''
    row.querySelector('.num')!.textContent = b?.[2] ?? ''
    row.querySelector<HTMLElement>('.fill')!.style.width = `${b?.[1] ?? 0}%`
  })
}

const familyPlaces = new WeakMap<Element, string>()

/** The map plots the scope's places; one with none says so over the map, which keeps the places it had. */
function scopeMap(bar: HTMLElement, picked: number | null): void {
  const slot = document.querySelector<HTMLElement>('[data-slot-mount="software-places"]')
  if (!slot) return
  if (!familyPlaces.has(slot)) familyPlaces.set(slot, slot.dataset.places ?? '')
  const all = familyPlaces.get(slot)!
  const segment = bar.dataset.placeSegments ?? ''
  const places =
    picked === null
      ? all
      : all
          .split(' ')
          .filter((_, i) => segment[i] === String(picked))
          .join(' ')
  for (const el of slots('unlocated')) el.hidden = places !== '' || all === ''
  if (!places || places === slot.dataset.places) return
  slot.dataset.places = places
  slot.dispatchEvent(new CustomEvent('nw:places', { bubbles: true })) // napplets/mount.ts, once it's loaded
}

function scopeRows(picked: number | null, version: string): void {
  const table = document.getElementById('sw-deployments')
  if (!table) return
  let shown = 0
  for (const tr of table.querySelectorAll<HTMLTableRowElement>('tbody tr[data-segment]')) {
    tr.hidden = picked === null ? 'extra' in tr.dataset : tr.dataset.segment !== String(picked)
    if (!tr.hidden) shown++
  }
  table.setAttribute('aria-rowcount', String(shown))
  emptyRow(table, picked !== null && !shown ? version : null)
}

/** Show (for `version`) or hide the row that says none of its relays is online; built with DOM APIs only. */
function emptyRow(table: HTMLElement, version: string | null): void {
  const tbody = table.querySelector('tbody')
  if (!tbody) return
  let tr = tbody.querySelector<HTMLTableRowElement>('tr[data-version-empty]')
  if (version === null) {
    if (tr) tr.hidden = true
    return
  }
  if (!tr) {
    tr = document.createElement('tr')
    tr.dataset.versionEmpty = ''
    const td = document.createElement('td')
    td.className = 'version-empty'
    td.colSpan = table.querySelector('thead tr')?.children.length ?? 1
    const box = document.createElement('div')
    box.className = 'empty'
    box.append(document.createElement('div'))
    td.append(box)
    tr.append(td)
    tbody.append(tr)
  }
  tr.querySelector('.empty > div')!.textContent = `none of the relays running ${version} is online.`
  tr.hidden = false
}

const barOf = (el: Element | null | undefined) => el?.closest<HTMLElement>('[data-version-bar]') ?? null
const pickedIn = (bar: Element): number =>
  segs(bar).findIndex((s) => s.getAttribute('aria-pressed') === 'true')

function clear(bar: HTMLElement): void {
  const was = pickedIn(bar)
  if (was < 0) return
  // "all versions" goes away with the scope: focus stays on the bar
  if (document.activeElement?.matches('[data-version-clear]')) segs(bar)[was]?.focus()
  applyVersion(bar, null)
}

export function onVersionClick(e: Event): void {
  const t = e.target as Element | null
  const hit = t?.closest?.<HTMLElement>('[data-version-seg], [data-version-fill], [data-version-clear]')
  const bar = barOf(hit)
  if (!hit || !bar) return
  if ('versionClear' in hit.dataset) return clear(bar)
  const i = 'versionFill' in hit.dataset ? Number(hit.dataset.versionFill) : segs(bar).indexOf(hit)
  applyVersion(bar, pickedIn(bar) === i ? null : i)
}

export function onVersionKey(e: KeyboardEvent): void {
  if (e.key !== 'Escape') return
  const bar = barOf((e.target as Element | null)?.closest?.('[data-version-seg], [data-version-clear]'))
  if (bar) clear(bar)
}

/** Mark the bar while it sits under the header. Rects, not scroll offsets: they hold at any interface scale. */
export function markStuck(): void {
  const dock = document.querySelector<HTMLElement>('main [data-version-dock]')
  const header = document.querySelector('.shell-header')
  if (!dock || !header) return
  dock.toggleAttribute(
    'data-stuck',
    dock.getBoundingClientRect().top - header.getBoundingClientRect().bottom < 1,
  )
}

export function installSoftwareHead(): void {
  if (installed) return
  installed = true
  document.addEventListener('click', onVersionClick)
  document.addEventListener('keydown', onVersionKey)
  document.addEventListener('scroll', markStuck, { passive: true })
  document.addEventListener('astro:page-load', markStuck) // a restored scroll position
}
