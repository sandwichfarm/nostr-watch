// Client behaviour of the relay section's server-rendered parts (mockups js/relaysec.js):
// - the hero's copy button (`button.copy[data-copy]`, layouts/copy.ts) copies its value (the relay url, a monitor's npub) and says
//   "copied" for a moment;
// - `time[data-ago]` cells, rendered relative to the snapshot at build time, are re-read against the clock.
// One delegated listener for the document, so it survives client-router swaps without re-binding.
import { ago } from '../domain/format.ts'
import { timeMode } from '../prefs/modes.ts'
import { installCopy } from './copy.ts'

export { onCopyClick } from './copy.ts'

let installed = false

export function refreshAgo(root: ParentNode = document, now = Date.now()): void {
  root.querySelectorAll<HTMLTimeElement>('time[data-ago]').forEach((t) => {
    const at = Date.parse(t.dateTime)
    if (Number.isFinite(at)) t.textContent = ago(at, now, timeMode())
  })
}

export function installRelayHead(): void {
  refreshAgo()
  if (installed) return
  installed = true
  installCopy()
  document.addEventListener('astro:page-load', () => refreshAgo())
}
