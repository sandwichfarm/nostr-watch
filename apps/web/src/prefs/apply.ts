// Runtime counterpart of the head script: when a pref changes, re-apply <html data-*> and lazy CSS.
import { applyDisplay, applyFont, applySkin } from '../styles/skins'
import type { PrefsStore } from './store'

type MM = (q: string) => { matches: boolean }

export function resolveScheme(pref: unknown, mm: MM | null): 'dark' | 'light' {
  if (pref === 'dark' || pref === 'light') return pref
  return mm?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}
export function resolveMotion(pref: unknown, mm: MM | null): 'full' | 'reduced' | 'off' {
  if (pref === 'full' || pref === 'reduced' || pref === 'off') return pref
  return mm?.('(prefers-reduced-motion: reduce)').matches ? 'reduced' : 'full'
}

export function applyPrefsToRoot(
  store: PrefsStore,
  doc: Document = document,
  mm: MM | null = globalThis.matchMedia?.bind(globalThis) ?? null,
): () => void {
  const root = doc.documentElement
  const run = () => {
    const p = store.all()
    applySkin(p['appearance.skin'], doc)
    applyFont(p['appearance.font'], doc)
    root.dataset.scheme = resolveScheme(p['appearance.scheme'], mm)
    const density = String(p['appearance.density'])
    if (density === 'auto') delete root.dataset.density
    else root.dataset.density = density
    root.dataset.scale = p['appearance.scale'] === 'off' ? 'off' : 'auto'
    root.dataset.motion = resolveMotion(p['motion.mode'], mm)
    applyDisplay(p['appearance.display'], doc)
    root.toggleAttribute('data-relay-colors', p['appearance.relayColors'] !== false)
    root.toggleAttribute('data-scan', p['appearance.scanlines'] !== false)
    root.dataset.numbers = String(p['appearance.numbers'])
    root.dataset.time = String(p['appearance.time'])
  }
  run()
  return store.subscribe(run)
}
