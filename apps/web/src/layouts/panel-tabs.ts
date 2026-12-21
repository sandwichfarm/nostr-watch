// Tabs inside a panel (WAI-ARIA tabs, automatic activation): a [data-panel-tabs] tablist whose role="tab" buttons name
// their panel with aria-controls. Anything marked data-tab-note="<panel id>" shows with that panel. The built page
// already has the first tab selected. Delegated listeners on the document, installed once, so they survive
// client-router swaps.
const TAB = '[data-panel-tabs] [role="tab"]'
let installed = false

const tabsOf = (tab: Element) => [
  ...tab.closest('[data-panel-tabs]')!.querySelectorAll<HTMLElement>('[role="tab"]'),
]

export function selectTab(tab: HTMLElement): void {
  for (const t of tabsOf(tab)) {
    const on = t === tab
    const id = t.getAttribute('aria-controls')!
    t.setAttribute('aria-selected', String(on))
    t.tabIndex = on ? 0 : -1
    const panel = document.getElementById(id)
    if (panel) panel.hidden = !on
    for (const note of document.querySelectorAll<HTMLElement>(`[data-tab-note="${id}"]`)) note.hidden = !on
  }
}

export function onTabClick(e: Event): void {
  const tab = (e.target as Element | null)?.closest?.<HTMLElement>(TAB)
  if (tab) selectTab(tab)
}

export function onTabKey(e: KeyboardEvent): void {
  if (e.ctrlKey || e.metaKey || e.altKey) return
  const tab = (e.target as Element | null)?.closest?.<HTMLElement>(TAB)
  if (!tab) return
  const tabs = tabsOf(tab)
  const i = tabs.indexOf(tab)
  const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key]
  if (to === undefined) return
  e.preventDefault()
  const next = tabs[(to + tabs.length) % tabs.length]!
  selectTab(next)
  next.focus()
}

export function installPanelTabs(): void {
  if (installed) return
  installed = true
  document.addEventListener('click', onTabClick)
  document.addEventListener('keydown', onTabKey)
}
