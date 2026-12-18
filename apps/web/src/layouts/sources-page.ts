// The sources page's client layer (mockups js/pages/sources.js): repaints each source card's state, the serving
// badge, the capability matrix, "your order" and the monitors in use from the visitor's prefs, and keeps them in
// step with the status-bar popover and the drawer (one shared store). "change in preferences" opens the drawer
// on the data sources group. Loaded by deferIslands; it re-runs itself on every ClientRouter page load.
// Health (sources/health-log.ts): each card's "last ok" and "p50", its state, nip-66's "last event" and the events
// feed come from the runtime record; the page also holds its own NIP-66 subscription open (as the home strip and
// /relays/ do), so the record has a fresh answer from the monitor relays while you look at it.
import { prefs, type PrefKey, type PrefsStore } from '../prefs/index.ts'
import { healthStates, matrixCells, sourceStates, srcName, type MatrixRow } from '../sources/view.ts'
import { liveAuthors, parseFill } from '../sources/monitors.ts'
import { healthLog, p50, type HealthLog, type HealthEvent } from '../sources/health-log.ts'
import { ago, clockOf, num } from '../domain/format.ts'
import { numMode, timeMode } from '../prefs/modes.ts'

const WORD: Record<string, string> = { live: 'live', off: 'disabled', down: 'down' }

const el = (doc: Document, tag: string, cls: string, text: string) => {
  const e = doc.createElement(tag)
  e.className = cls
  e.textContent = text
  return e
}

const SRC_LABEL: Record<string, string> = { rest: 'api', cvm: 'cvm', nip66: 'nip-66', router: 'router' }
const KIND_CLS: Record<string, string> = { ok: 'ok-text', warn: 'warn-text', bad: 'bad-text' }

/** An event's time cell: −m:ss before now (the mockup's), or the clock in the absolute and utc time styles. */
export function eventTime(at: number, now: number, mode = timeMode()): string {
  if (mode !== 'relative') return clockOf(Math.floor(at / 1000), mode)
  const s = Math.max(0, Math.round((now - at) / 1000))
  return `−${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** "last ok", "p50", nip-66's "last event" and the events feed from the health record. */
export function paintHealth(root: HTMLElement, log: HealthLog, now = Date.now()): void {
  const doc = root.ownerDocument
  const { sources } = log.get()
  for (const card of root.querySelectorAll<HTMLElement>('.src-card[data-src]')) {
    const rec = sources[(card.dataset.src ?? '') as 'rest']
    const last = card.querySelector<HTMLElement>('[data-health="last"]')
    if (last)
      last.textContent = rec?.lastOk
        ? ago(rec.lastOk, now, timeMode())
        : rec?.lastFail
          ? `${ago(rec.lastFail, now, timeMode())} · ${rec.reason ?? 'failed'}`
          : '—'
    const med = card.querySelector<HTMLElement>('[data-health="p50"]')
    const m = p50(rec, now)
    if (med) med.textContent = m === null ? '—' : `${num(m, numMode())} ms`
    const ev = card.querySelector<HTMLTimeElement>('time[data-last-event]')
    if (ev && rec?.lastEvent) ev.dateTime = new Date(rec.lastEvent).toISOString()
  }
  const feed = root.querySelector<HTMLElement>('[data-src-events]')
  if (!feed) return
  const recent = log.recent(now)
  if (!recent.length) {
    if (feed.dataset.painted) {
      // back to the build's empty-state row
      feed.replaceChildren(row(doc, '—', '—', 'faint', 'no source events yet', true))
      delete feed.dataset.painted
    }
    return
  }
  feed.dataset.painted = '1'
  feed.replaceChildren(
    ...recent.map((e: HealthEvent) =>
      row(doc, eventTime(e.at, now), SRC_LABEL[e.src] ?? e.src, KIND_CLS[e.kind] ?? 'muted', e.msg),
    ),
  )
}

const row = (doc: Document, t: string, src: string, cls: string, msg: string, empty = false) => {
  const ev = doc.createElement('div')
  ev.className = 'ev'
  ev.append(
    el(doc, 'span', 'muted', t),
    el(doc, 'span', cls, src),
    el(doc, 'span', empty ? 'muted' : '', msg),
  )
  return ev
}

export function paintSources(
  root: HTMLElement,
  store: PrefsStore,
  now = Date.now(),
  log: HealthLog = healthLog(),
): void {
  const doc = root.ownerDocument
  const order = store.get('sources.order' as PrefKey) as string[]
  const enabled = store.get('sources.enabled' as PrefKey) as string[]
  // only the sources this build serves (cards present on the page), in the visitor's order
  const built = new Set(
    [...root.querySelectorAll<HTMLElement>('.src-card[data-src]')].map((c) => c.dataset.src),
  )
  const ord = order.filter((s) => built.has(s))
  const { states, primary } = sourceStates(ord, enabled, healthStates(log.get(), now))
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
    // automatic: the defaults plus the top-up to `monitors.minActive` (sources/monitors.ts › liveAuthors)
    const card = root.querySelector<HTMLElement>('[data-src="nip66"]')
    const auto = liveAuthors(
      [],
      (card?.dataset.monitors ?? '').split(','),
      parseFill(card?.dataset.monitorFill),
      store.get('monitors.minActive' as PrefKey),
    ).length
    use.dataset.auto ??= use.textContent ?? '' // the build's count, when the card carries no defaults
    const tail = use.nextSibling
    use.textContent = sel.length ? String(sel.length) : auto ? String(auto) : use.dataset.auto
    if (tail?.nodeType === Node.TEXT_NODE)
      tail.textContent = sel.length ? ' in use (custom)' : ' in use (auto)'
  }
  paintHealth(root, log, now)
  root.querySelectorAll<HTMLTimeElement>('time[data-ago]').forEach((t) => {
    const at = Date.parse(t.dateTime)
    if (Number.isFinite(at)) t.textContent = ago(at, now, timeMode())
  })
}

type Probe = (root: HTMLElement, store: PrefsStore) => () => void
/**
 * The page's own NIP-66 subscription (new 30166 reports from now on, from the visitor's monitors) with its
 * health watched: the monitor relays' answer time is the p50, their answer "last ok", their reports "last event".
 */
export const probeNip66: Probe = (root, store) => {
  const card = root.querySelector<HTMLElement>('.src-card[data-src="nip66"]')
  const enabled = store.get('sources.enabled' as PrefKey) as string[]
  if (!card || !enabled.includes('nip66') || store.get('table.live' as PrefKey) === false) return () => {}
  let stop = () => {}
  let cancelled = false
  void Promise.all([
    import('../runtime/store.ts'),
    import('../sources/nip66-watch.ts'),
    import('../sources/nip66.ts'),
    // test builds only: the condition is a build-time constant, so a production build has neither the import
    // nor the parameter (tests/dist/test-overrides.test.ts)
    import.meta.env.DEV || import.meta.env.PUBLIC_NW_TEST_OVERRIDES === '1'
      ? import('../islands/relay/test-overrides.ts').then((t) => t.testRelayOverride(location.search))
      : null,
  ])
    .then(([{ getRuntime }, { watchNip66 }, { KIND_DISCOVERY }, override]) => {
      if (cancelled) return
      const relays = override || (card.dataset.relays ?? '').split(',').filter(Boolean)
      if (!relays.length) return
      const rt = getRuntime()
      const authors = liveAuthors(
        store.get('monitors.selected' as PrefKey),
        (card.dataset.monitors ?? '').split(','),
        parseFill(card.dataset.monitorFill),
        store.get('monitors.minActive' as PrefKey),
      )
      const unwatch = watchNip66(rt.pool, relays)
      const sub = rt.pool
        .subscription(relays, {
          kinds: [KIND_DISCOVERY],
          since: Math.floor(Date.now() / 1000),
          ...(authors.length ? { authors } : {}),
        })
        .subscribe({ error: () => {} })
      stop = () => (sub.unsubscribe(), unwatch())
    })
    .catch(() => {})
  return () => {
    cancelled = true
    stop()
  }
}

let off: (() => void) | null = null

export function installSources(
  doc: Document = document,
  { log = healthLog(), probe = probeNip66 }: { log?: HealthLog; probe?: Probe } = {},
): boolean {
  off?.()
  off = null
  const root = [...doc.querySelectorAll<HTMLElement>('[data-sources-page]')].find(
    (el) => !el.closest('.choreo-ghost'),
  )
  if (!root) return false
  const store = prefs()
  const paint = () => paintSources(root, store, Date.now(), log)
  paint()
  const unsub = store.subscribe(paint)
  const unlog = log.subscribe(paint)
  const tick = setInterval(paint, 1000) // the feed's −m:ss and the ages move with the clock
  const unprobe = probe(root, store)
  const onSwap = () => off?.()
  doc.addEventListener('astro:before-swap', onSwap)
  const open = root.querySelector<HTMLAnchorElement>('[data-open-prefs]')
  const onOpen = (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
    e.preventDefault()
    void import('../islands/shell/statusbar-prefs.ts').then((m) => m.togglePrefsDrawer(doc, 'data'))
  }
  open?.addEventListener('click', onOpen)
  off = () => {
    unsub()
    unlog()
    clearInterval(tick)
    unprobe()
    doc.removeEventListener('astro:before-swap', onSwap)
    open?.removeEventListener('click', onOpen)
    off = null
  }
  return true
}

if (typeof document !== 'undefined') {
  document.addEventListener('astro:page-load', () => installSources())
  installSources()
}
