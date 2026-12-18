// The status bar's "monitors in use" segment, kept current in the browser: how many monitors the live NIP-66 queries
// read (the visitor's choice, preference `monitors.selected`, else the default set topped up as
// sources/monitors.ts › liveAuthors does) and how many of those were on schedule at the snapshot. The build writes
// the defaults, the top-up ranking and the monitors on schedule (8-hex key prefixes) on the segment; the segment
// persists across navigations, so a choice made on /monitors/ shows on every page at once.
import { prefs } from '../../prefs/index.ts'
import { liveAuthors, parseFill } from '../../sources/monitors.ts'

const list = (raw: string | undefined) => (raw ?? '').split(',').filter(Boolean)

/** Repaint one segment from the preferences `get` reads. */
export function paintMonitorsInUse(seg: HTMLElement, get: (key: string) => unknown): void {
  const active = new Set(list(seg.dataset.monActive))
  const used = liveAuthors(
    get('monitors.selected'),
    list(seg.dataset.monitors),
    parseFill(seg.dataset.monitorFill),
    get('monitors.minActive'),
  )
  const on = used.filter((pk) => active.has(pk.slice(0, 8))).length
  const n = seg.querySelector('[data-mon-n]')
  if (n) n.textContent = `${on}/${used.length}`
  const dot = seg.querySelector('.dot')
  dot?.classList.toggle('live', on === used.length)
  dot?.classList.toggle('half', on !== used.length)
  seg.title = `monitors in use: ${used.length}, ${on} on schedule`
}

let installed = false
export function installMonitorsInUse(doc: Document = document): void {
  if (installed) return
  installed = true
  const store = prefs()
  const paint = () =>
    doc
      .querySelectorAll<HTMLElement>('[data-mon-seg]')
      .forEach((seg) => paintMonitorsInUse(seg, (k) => store.get(k as never)))
  paint()
  store.subscribe(
    (_, changed) =>
      (changed.includes('monitors.selected') || changed.includes('monitors.minActive')) && paint(),
  )
  doc.addEventListener('astro:page-load', paint)
}
