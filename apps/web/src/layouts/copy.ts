// Copy buttons (mockups core.js › copyText): any `button[data-copy]` copies its value and says "copied" for a
// moment. One delegated listener per document, installed at idle by the status bar (so pages such as /about/ add
// no script of their own) and by the relay-section pages; the flag on globalThis keeps it to one listener even if
// the two callers end up in different chunks.
import { copyText } from '../ui/copy.ts'

type CopyGlobal = { __nwCopy?: boolean }

export function onCopyClick(e: Event): void {
  const btn = (e.target as Element | null)?.closest?.<HTMLButtonElement>('button[data-copy]')
  if (!btn) return
  const value = btn.dataset.copy ?? ''
  void copyText(value)
  const label = btn.lastChild
  if (!label || label.nodeType !== Node.TEXT_NODE) return
  // back to the button's own words ("copy", "copy npub") afterwards, however often it is clicked
  const was = (btn.dataset.label ??= label.textContent ?? 'copy')
  label.textContent = 'copied'
  setTimeout(() => (label.textContent = was), 1600)
}

export function installCopy(doc: Document = document): void {
  const g = globalThis as CopyGlobal
  if (g.__nwCopy) return
  g.__nwCopy = true
  doc.addEventListener('click', onCopyClick)
}
