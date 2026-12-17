// Client behaviour of the relay section's server-rendered parts (mockups js/relaysec.js):
// - the hero's copy button (`button.copy[data-copy]`) copies its value (the relay url, a monitor's npub) and says
//   "copied" for a moment;
// - `time[data-ago]` cells, rendered relative to the snapshot at build time, are re-read against the clock.
// One delegated listener for the document, so it survives client-router swaps without re-binding.
import { ago } from '../domain/format.ts'

let installed = false

export function refreshAgo(root: ParentNode = document, now = Date.now()): void {
  root.querySelectorAll<HTMLTimeElement>('time[data-ago]').forEach((t) => {
    const at = Date.parse(t.dateTime)
    if (Number.isFinite(at)) t.textContent = ago(at, now)
  })
}

export function onCopyClick(e: Event): void {
  const btn = (e.target as Element | null)?.closest?.<HTMLButtonElement>('button.copy[data-copy]')
  if (!btn) return
  const value = btn.dataset.copy ?? ''
  void navigator.clipboard?.writeText(value).catch(() => {})
  const label = btn.lastChild
  if (!label || label.nodeType !== Node.TEXT_NODE) return
  // back to the button's own words ("copy", "copy npub") afterwards, however often it is clicked
  const was = (btn.dataset.label ??= label.textContent ?? 'copy')
  label.textContent = 'copied'
  setTimeout(() => (label.textContent = was), 1600)
}

export function installRelayHead(): void {
  refreshAgo()
  if (installed) return
  installed = true
  document.addEventListener('click', onCopyClick)
  document.addEventListener('astro:page-load', () => refreshAgo())
}
