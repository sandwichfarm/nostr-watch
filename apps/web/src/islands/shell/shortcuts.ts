// Single-key shortcuts (mockups shell.js › shortcuts; preferences › accessibility › single-key shortcuts):
// `/` search, `,` preferences, `t` theme, `g` then r/m/o/s to go. ⌘K/Ctrl+K is statusbar.ts's and works with the
// pref off. Loaded at idle by statusbar.ts, so no page's initial module graph carries it.

export type ShortcutDeps = {
  /** the `a11y.shortcuts` pref */
  enabled: () => boolean
  search: () => void
  openPrefs: () => void
  toggleTheme: () => void
  go: (path: string) => void
}

/** the second key after `g` (mockups shell.js › shortcuts: r m o s; home is the wordmark) */
export const GO: Record<string, string> = {
  r: '/relays/',
  m: '/monitors/',
  o: '/operators/',
  s: '/software/',
}
/** how long the `g` waits for its second key */
export const G_WAIT_MS = 1500

const TYPING = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])'

/** True when a key is typed into a field (or inside an open dialog's own field), so it isn't a shortcut. */
export const isTyping = (t: EventTarget | null): boolean =>
  !!(t as Element | null)?.closest?.(TYPING) || !!(t as HTMLElement | null)?.isContentEditable

export function installShortcuts(
  doc: Document,
  deps: ShortcutDeps,
  now: () => number = () => Date.now(),
): () => void {
  let gAt = -Infinity
  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.repeat) return
    if (e.metaKey || e.ctrlKey || e.altKey) return
    if (isTyping(e.composedPath()[0] ?? e.target) || !deps.enabled()) {
      gAt = -Infinity
      return
    }
    const k = e.key
    if (now() - gAt <= G_WAIT_MS) {
      gAt = -Infinity
      const path = GO[k.toLowerCase()]
      if (path) {
        e.preventDefault()
        deps.go(path)
      }
      return
    }
    if (k === 'g') gAt = now()
    else if (k === '/') {
      e.preventDefault()
      deps.search()
    } else if (k === ',') {
      e.preventDefault()
      deps.openPrefs()
    } else if (k === 't') deps.toggleTheme()
  }
  doc.addEventListener('keydown', onKey)
  return () => doc.removeEventListener('keydown', onKey)
}

/** Soft navigation through the header's own link (so the page transition runs), else a plain load. */
export function goTo(doc: Document, path: string): void {
  const a = doc.querySelector<HTMLAnchorElement>(`.shell-header .nav a[href="${path}"]`)
  if (a) a.click()
  else doc.location.assign(path)
}

/** The header search, as ⌘K: focus it where it's shown, else the relays page (its search). */
export function focusSearch(doc: Document): void {
  const input = doc.querySelector<HTMLInputElement>('.shell-header .search input')
  if (input && input.getClientRects().length) input.focus()
  else doc.location.assign('/relays/')
}

/** The app's wiring: the prefs store for the switch and the theme, the status bar's drawer for `,`. */
export async function installAppShortcuts(doc: Document = document): Promise<() => void> {
  const { prefs, applyPrefsToRoot } = await import('../../prefs/index.ts')
  const store = prefs()
  return installShortcuts(doc, {
    enabled: () => store.get('a11y.shortcuts') !== false,
    search: () => focusSearch(doc),
    openPrefs: () =>
      void import('./statusbar-prefs.ts').then((m) => m.togglePrefsDrawer(doc)).catch(() => {}),
    // the header's theme toggle (statusbar.ts › onTheme): flip the resolved scheme and store it
    toggleTheme: () => {
      store.set('appearance.scheme', doc.documentElement.dataset.scheme === 'light' ? 'dark' : 'light')
      applyPrefsToRoot(store)
    },
    go: (path) => goTo(doc, path),
  })
}
