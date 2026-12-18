// The display pass (preferences › numbers and time) for text the build wrote: the static HTML carries the
// defaults (1,234 and "5m ago"), and this re-renders it in the visitor's style once the page is idle, and again
// whenever the style changes. Islands and live layers format through domain/format.ts, which reads the same
// <html data-numbers / data-time>, so both agree. Text only: no markup is parsed or written.
import { ago, GROUP_SEP, type NumMode } from '../domain/format.ts'
import { numMode, timeMode } from './modes.ts'

/** where a grouped-looking number is not a count: code, keys, raw values, form fields */
const SKIP = 'code, pre, script, style, textarea, input, kbd, samp, [data-raw]'
/** an en-grouped whole number (the build's output), not inside a longer number or a decimal */
const GROUPED = /(?<![\d.,])\d{1,3}(?:,\d{3})+(?![\d,]|\.\d)/g

const seen = new WeakMap<Text, { src: string; out: string }>()

/** Regroup the build's numbers under `root` in `mode`; reversible (the build's text is kept per node). */
export function regroup(root: Node, mode: NumMode = numMode()): number {
  const doc = root.ownerDocument ?? (root as Document)
  const walk = doc.createTreeWalker(root, 4 /* SHOW_TEXT */)
  let changed = 0
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const t = n as Text
    let rec = seen.get(t)
    if (rec && t.data !== rec.out) rec = undefined // re-rendered since: its new text is the source
    const src = rec ? rec.src : t.data
    if (!/\d,\d{3}/.test(src) || t.parentElement?.closest(SKIP)) continue
    const out = mode === 'en' ? src : src.replace(GROUPED, (m) => m.replaceAll(',', GROUP_SEP[mode]))
    seen.set(t, { src, out })
    if (out !== t.data) {
      t.data = out
      changed++
    }
  }
  return changed
}

/** `time[data-ago][datetime]` in the visitor's time style: relative to now, or the time itself. */
export function retime(root: ParentNode, now = Date.now()): number {
  let n = 0
  root.querySelectorAll<HTMLTimeElement>('time[data-ago][datetime]').forEach((t) => {
    const at = Date.parse(t.dateTime)
    if (!Number.isFinite(at)) return
    const text = ago(at, now, timeMode())
    if (t.textContent !== text) {
      t.textContent = text
      n++
    }
  })
  return n
}

export function applyDisplay(doc: Document = document): void {
  const main = doc.querySelector('main') ?? doc.body
  if (!main) return
  regroup(main)
  retime(main)
  const bar = doc.querySelector('.statusbar')
  if (bar) regroup(bar)
}

let installed = false
/** Run the pass now, after each soft navigation, and whenever <html data-numbers / data-time> changes. */
export function installDisplay(doc: Document = document): () => void {
  if (installed) return () => {}
  installed = true
  const run = () => applyDisplay(doc)
  run()
  doc.addEventListener('astro:page-load', run)
  const mo = new MutationObserver(run)
  mo.observe(doc.documentElement, { attributes: true, attributeFilter: ['data-numbers', 'data-time'] })
  return () => {
    installed = false
    doc.removeEventListener('astro:page-load', run)
    mo.disconnect()
  }
}
