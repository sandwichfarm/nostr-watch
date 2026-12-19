// Client behaviour of the server-rendered compact relay table (layouts/RelayDt.astro; mockups js/table.js):
// - a header click (or Enter) sorts by that column, again to reverse; aria-sort and the arrow follow;
// - a row click (outside its link, checkbox or button) or Enter opens the relay through its link, so the
//   client router handles it; j/k and the arrow keys move between the visible rows; x ticks the row's checkbox;
// - ticking selects the row, at most four (the compare set).
// Delegated listeners on the document, installed once, so they survive client-router swaps.

const TABLE = '[data-relay-dt] table.dt'
export const MAX_SELECTED = 4

let installed = false

const rowsOf = (tbody: HTMLTableSectionElement) =>
  [...tbody.rows].filter((tr) => tr.dataset.url !== undefined)

/** The sort value of a row's cell: numbers compare as numbers, everything else as text. */
function valueOf(tr: HTMLTableRowElement, col: string): number | string {
  const raw = tr.querySelector<HTMLElement>(`td[data-col="${col}"]`)?.dataset.v ?? ''
  const n = Number(raw)
  return raw !== '' && Number.isFinite(n) ? n : raw.toLowerCase()
}

export function sortBy(th: HTMLTableCellElement): void {
  const table = th.closest('table')
  const tbody = table?.tBodies[0]
  const col = th.dataset.col
  if (!table || !tbody || !col) return
  const dir = th.getAttribute('aria-sort') === 'ascending' ? -1 : 1
  const rows = rowsOf(tbody)
  rows.sort((a, b) => {
    const x = valueOf(a, col)
    const y = valueOf(b, col)
    return (x < y ? -1 : x > y ? 1 : 0) * dir
  })
  tbody.append(...rows)
  rows.forEach((tr, i) => tr.setAttribute('aria-rowindex', String(i + 2)))
  for (const h of table.querySelectorAll<HTMLTableCellElement>('thead th[data-col]')) {
    h.removeAttribute('aria-sort')
    h.querySelector('.arr')?.remove()
  }
  th.setAttribute('aria-sort', dir > 0 ? 'ascending' : 'descending')
  const arr = document.createElement('span')
  arr.className = 'arr'
  arr.setAttribute('aria-hidden', 'true') // the header's name stays its label; aria-sort says the order
  arr.textContent = dir > 0 ? '↑' : '↓'
  th.append(arr)
}

const visibleLink = (tr: HTMLTableRowElement) =>
  [...tr.querySelectorAll<HTMLAnchorElement>('a.host-link')].find((a) => a.offsetParent !== null) ??
  tr.querySelector<HTMLAnchorElement>('a.host-link')

export function onClick(e: Event): void {
  const t = e.target as Element | null
  const th = t?.closest?.<HTMLTableCellElement>(`${TABLE} thead th[data-col]`)
  if (th) return sortBy(th)
  const tr = t?.closest?.<HTMLTableRowElement>(`${TABLE} tbody tr[data-url]`)
  if (!tr || t?.closest('input, a, button')) return
  visibleLink(tr)?.click()
}

export function onChange(e: Event): void {
  const box = e.target as HTMLInputElement | null
  const tr = box?.closest?.<HTMLTableRowElement>(`${TABLE} tbody tr[data-url]`)
  if (!box || !tr || box.type !== 'checkbox') return
  const tbody = tr.parentElement!
  if (box.checked && tbody.querySelectorAll('tr.selected').length >= MAX_SELECTED) box.checked = false
  tr.classList.toggle('selected', box.checked)
}

export function onKey(e: KeyboardEvent): void {
  const t = e.target as HTMLElement | null
  const th = t?.closest?.<HTMLTableCellElement>(`${TABLE} thead th[data-col]`)
  if (th && e.key === 'Enter') return sortBy(th)
  const tr = t?.closest?.<HTMLTableRowElement>(`${TABLE} tbody tr[data-url]`)
  if (!tr || tr !== t) return
  // rows a filter hides (the software page's version bar) are skipped
  const rows = rowsOf(tr.parentElement as HTMLTableSectionElement).filter((r) => !r.hidden || r === tr)
  const i = rows.indexOf(tr)
  if (e.key === 'Enter') visibleLink(tr)?.click()
  else if (e.key === 'j' || e.key === 'ArrowDown') rows[Math.min(rows.length - 1, i + 1)]?.focus()
  else if (e.key === 'k' || e.key === 'ArrowUp') rows[Math.max(0, i - 1)]?.focus()
  else if (e.key === 'x') tr.querySelector<HTMLInputElement>('input[type="checkbox"]')?.click()
  else return
  e.preventDefault()
}

export function installRelayDt(): void {
  if (installed) return
  installed = true
  document.addEventListener('click', onClick)
  document.addEventListener('change', onChange)
  document.addEventListener('keydown', onKey)
}
