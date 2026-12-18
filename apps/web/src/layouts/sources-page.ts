// The sources page's client layer (mockups js/pages/sources.js): repaints each source card's state, the serving
// badge, the capability matrix, "your order" and the monitors in use from the visitor's prefs, and keeps them in
// step with the status-bar popover and the drawer (one shared store). "change in preferences" opens the drawer
// on the data sources group. Loaded by deferIslands; it re-runs itself on every ClientRouter page load.
import { prefs, type PrefKey, type PrefsStore } from '../prefs/index.ts'
import { matrixCells, sourceStates, srcName, type MatrixRow } from '../sources/view.ts'
import { ago } from '../domain/format.ts'

const WORD: Record<string, string> = { live: 'live', off: 'disabled', down: 'down' }

const el = (doc: Document, tag: string, cls: string, text: string) => {
  const e = doc.createElement(tag)
  e.className = cls
  e.textContent = text
  return e
}

export function paintSources(root: HTMLElement, store: PrefsStore, now = Date.now()): void {
  const doc = root.ownerDocument
  const order = store.get('sources.order' as PrefKey) as string[]
  const enabled = store.get('sources.enabled' as PrefKey) as string[]
  // only the sources this build serves (cards present on the page), in the visitor's order
  const built = new Set(
    [...root.querySelectorAll<HTMLElement>('.src-card[data-src]')].map((c) => c.dataset.src),
  )
  const ord = order.filter((s) => built.has(s))
  const { states, primary } = sourceStates(ord, enabled)
  for (const card of root.querySelectorAll<HTMLElement>('.src-card[data-src]')) {
    const s = card.dataset.src ?? ''
    const st = states[s] ?? 'live'
    card.classList.remove('live', 'off', 'down')
    card.classList.add(st)
    const dot = card.querySelector('.panel-head .dot')
    if (dot) dot.className = `dot ${st}`
    card
      .querySelector('[data-src-state]')
      ?.replaceChildren(
        s === primary ? el(doc, 'span', 'badge live', 'serving') : el(doc, 'span', 'muted', WORD[st]!),
      )
  }
  const heads = root.querySelectorAll<HTMLElement>('[data-matrix] th[data-col]')
  ord.forEach((s, i) => heads[i] && (heads[i].textContent = srcName(s)))
  for (const tr of root.querySelectorAll<HTMLElement>('[data-matrix] tr[data-cap]')) {
    const can = (tr.dataset.can ?? '').split(',').filter(Boolean)
    const row: MatrixRow = { cap: tr.dataset.cap ?? '', can, snapshot: tr.dataset.snapshot === 'true' }
    const { cells, snapshot } = matrixCells(row, ord, states)
    const tds = tr.querySelectorAll<HTMLElement>('td[data-cell]')
    cells.forEach((c, i) => {
      const td = tds[i]
      if (!td) return
      td.className = c.cls
      td.textContent = c.text
    })
    const snap = tr.querySelector<HTMLElement>('td[data-snap]')
    if (snap) ((snap.className = snapshot.cls), (snap.textContent = snapshot.text))
  }
  const o = root.querySelector('[data-order]')
  if (o) o.textContent = ord.map(srcName).join(' › ')
  const sel = store.get('monitors.selected' as PrefKey) as string[]
  const use = root.querySelector<HTMLElement>('[data-in-use]')
  if (use) {
    use.dataset.auto ??= use.textContent ?? ''
    const tail = use.nextSibling
    use.textContent = sel.length ? String(sel.length) : use.dataset.auto
    if (tail?.nodeType === Node.TEXT_NODE)
      tail.textContent = sel.length ? ' in use (custom)' : ' in use (auto)'
  }
  root.querySelectorAll<HTMLTimeElement>('time[data-ago]').forEach((t) => {
    const at = Date.parse(t.dateTime)
    if (Number.isFinite(at)) t.textContent = ago(at, now)
  })
}

let off: (() => void) | null = null

export function installSources(doc: Document = document): boolean {
  off?.()
  off = null
  const root = doc.querySelector<HTMLElement>('[data-sources-page]')
  if (!root) return false
  const store = prefs()
  const paint = () => paintSources(root, store)
  paint()
  const unsub = store.subscribe(paint)
  const open = root.querySelector<HTMLAnchorElement>('[data-open-prefs]')
  const onOpen = (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
    e.preventDefault()
    void import('../islands/shell/statusbar-prefs.ts').then((m) => m.togglePrefsDrawer(doc, 'data'))
  }
  open?.addEventListener('click', onOpen)
  off = () => {
    unsub()
    open?.removeEventListener('click', onOpen)
  }
  return true
}

if (typeof document !== 'undefined') {
  document.addEventListener('astro:page-load', () => installSources())
  installSources()
}
