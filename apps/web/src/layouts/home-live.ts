// The home page's live strip (mockups js/pages/home.js › feed): the build renders the snapshot's newest reports
// into six fixed `.ev` rows; this module, loaded at idle, subscribes the shared pool to new NIP-66 30166 reports
// from the live monitors and writes each verified report into the top row, moving the others down. The rows are
// reused (text and attributes rewritten), so nothing is inserted or removed and nothing below the strip moves.
// Reports enter at most one per PACE_MS, the mockup's live tick: a monitor publishes its reports in bursts, and a
// burst written straight through would churn the rows faster than they can be read. Only the newest pending reports
// are kept (as many as there are rows). `pause` stops new reports from entering, as in the mockup, and drops the
// pending ones; `resume` lets them in again.
import type { NostrEvent } from 'applesauce-core/helpers'
import { verifyEvent } from 'applesauce-core/helpers/event'
import { getRuntime, type Runtime } from '../runtime/store.ts'
import { KIND_DISCOVERY, patchesFrom30166 } from '../sources/nip66.ts'
import { liveAuthors, parseFill } from '../sources/monitors.ts'
import { wireChanges } from './home-changes.ts'
import { watchNip66 } from '../sources/nip66-watch.ts'
import { normalizeRelayUrl, relayPath } from '../domain/relay-path.ts'
import { relayTint } from '../domain/pastel.ts'
import { hostOf, type FeedEntry } from '../domain/home-view.ts'
import { clockOf, num } from '../domain/format.ts'
import { numMode, timeMode } from '../prefs/modes.ts'
import { createFlasher, type FlashMode } from '../motion/flash.ts'
import { appAnnouncer } from '../islands/shell/announce.ts'
import { prefs } from '../prefs/index.ts'
import { TEST_OVERRIDES, testRelayOverride } from '../islands/relay/test-overrides.ts'

const HEX = /^[0-9a-f]{64}$/
/** One new row per tick at most (mockups js/shell.js › startLive: 1700 ms). */
export const PACE_MS = 1700

/** `data-names`: a JSON object of monitor pubkey → name; anything malformed is dropped. */
export function parseNames(raw: string | undefined): Map<string, string> {
  const out = new Map<string, string>()
  try {
    const v: unknown = JSON.parse(raw ?? '{}')
    if (v && typeof v === 'object' && !Array.isArray(v))
      for (const [k, n] of Object.entries(v as Record<string, unknown>))
        if (HEX.test(k) && typeof n === 'string' && n) out.set(k, n.slice(0, 60))
  } catch {
    /* none */
  }
  return out
}

export const relaysOf = (raw: string | undefined): string[] =>
  (raw ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^wss:\/\/[^\s/]+\/?$/i.test(s))
    .slice(0, 8)

/** A verified 30166 report → a strip entry (null when it names no valid relay). */
export function entryOf(e: NostrEvent, names: ReadonlyMap<string, string>, now: number): FeedEntry | null {
  if (e.kind !== KIND_DISCOVERY) return null
  const url = normalizeRelayUrl(e.tags.find((t) => t[0] === 'd')?.[1])
  if (!url) return null
  const p = patchesFrom30166([e], now)[0]
  const name = names.get(e.pubkey)
  return {
    at: e.created_at,
    url,
    host: hostOf(url),
    state: p?.state ?? 'online',
    open: p?.rtt?.open ?? null,
    seenBy: name ? [name] : [],
  }
}

/** Keep the relay link and list action in sync when reusing a live row. */
export function paintRow(row: HTMLElement, e: FeedEntry): void {
  const [time, link, state, open, seen, add] = [...row.children] as HTMLElement[]
  if (!time || !link || !state || !open || !seen) return
  time.textContent = clockOf(e.at, timeMode())
  const a = link as HTMLAnchorElement
  a.href = relayPath(e.url) ?? `/relays/_/?url=${encodeURIComponent(e.url)}`
  a.textContent = e.host
  if (add) {
    add.dataset.addRelay = e.url
    add.setAttribute('aria-label', `add ${e.url} to a list`)
  }
  const t = relayTint(e.url)
  a.style.setProperty('--rc-h', String(t.h))
  a.style.setProperty('--rc-j', t.j.toFixed(3))
  state.className = `state ${e.state}`
  state.textContent = e.state
  open.textContent = e.open != null ? `${num(e.open, numMode())} ms` : '—'
  seen.textContent = e.seenBy.length ? `seen by ${e.seenBy.join(', ')}` : ''
}

/** Read a row back into an entry (the build's rows carry their url and time as data attributes). */
function readRow(row: HTMLElement): FeedEntry | null {
  const [time, link, state, open, seen] = [...row.children] as HTMLElement[]
  const url = row.dataset.url
  const at = Number(row.dataset.at)
  if (!url || !Number.isFinite(at) || !link || !state || !open || !seen || !time) return null
  const st = state.textContent?.trim()
  const ms = Number((open.textContent ?? '').replace(/[^0-9]/g, ''))
  const by = (seen.textContent ?? '').replace(/^seen by /, '').trim()
  return {
    at,
    url,
    host: link.textContent ?? hostOf(url),
    state: st === 'stale' || st === 'offline' ? st : 'online',
    open: /\d/.test(open.textContent ?? '') ? ms : null,
    seenBy: by ? by.split(', ') : [],
  }
}

export interface LiveSource {
  relays: string[]
  /** the monitors to read; empty means all */
  authors: string[]
}
/** Where the page's live reads go and whose events count, from the strip's attributes; null when live data is off. */
export function liveSource(host: HTMLElement): LiveSource | null {
  const relays = (TEST_OVERRIDES && testRelayOverride(location.search)) || relaysOf(host.dataset.live)
  const p = prefs()
  const enabled = p.get('sources.enabled') as string[]
  if (!relays.length || p.get('table.live') === false || !enabled.includes('nip66')) return null
  const authors = liveAuthors(
    p.get('monitors.selected'),
    (host.dataset.monitors ?? '').split(','),
    parseFill(host.dataset.monitorFill),
    p.get('monitors.minActive'),
  )
  return { relays, authors }
}

/** Wire one strip: the pause button now, the live subscription when live data is on. Returns a stop function. */
export function wireStrip(
  host: HTMLElement,
  rt: () => Runtime = getRuntime,
  now: () => number = () => Math.floor(Date.now() / 1000),
  paceMs = PACE_MS,
): () => void {
  if (host.dataset.wired) return () => {}
  host.dataset.wired = 'on'
  const rows = [...host.querySelectorAll<HTMLElement>('.livefeed > .ev')]
  const entries = rows.map(readRow)
  let paused = false
  const queue: FeedEntry[] = []
  let timer: ReturnType<typeof setTimeout> | undefined
  let last = -Infinity
  const btn = host.querySelector<HTMLButtonElement>('[data-live-pause]')
  const onPause = () => {
    paused = !paused
    if (paused) queue.length = 0
    btn?.setAttribute('aria-pressed', String(paused))
    if (btn) btn.textContent = paused ? 'resume' : 'pause'
  }
  btn?.addEventListener('click', onPause)
  const stopBtn = () => btn?.removeEventListener('click', onPause)

  const source = liveSource(host)
  if (!rows.length || !source) return () => (stopBtn(), delete host.dataset.wired)
  const { relays, authors } = source
  const p = prefs()
  const names = parseNames(host.dataset.names)
  const flasher = createFlasher({
    mode: () => (document.documentElement.dataset.motion as FlashMode) || 'full',
    enabled: () => p.get('motion.flash') !== 'off',
  })
  // screen readers hear the strip's reports at the visitor's level (preferences › live announcements)
  const announcer = appAnnouncer((k) => p.get(k))
  const seen = new Set<string>()
  const show = (entry: FeedEntry) => {
    entries.unshift(entry)
    entries.length = rows.length
    rows.forEach((r, i) => {
      const en = entries[i]
      if (en) {
        paintRow(r, en)
        r.dataset.url = en.url
        r.dataset.at = String(en.at)
      }
    })
    document.documentElement.dataset.liveAt = String(entry.at)
    announcer.report([{ host: entry.host, state: entry.state, open: entry.open }])
    flasher.flash(rows[0]!)
    last = Date.now()
  }
  const pump = () => {
    timer = undefined
    const next = queue.shift()
    if (!next) return
    show(next)
    if (queue.length) timer = setTimeout(pump, paceMs)
  }
  const enqueue = (entry: FeedEntry) => {
    queue.push(entry)
    if (queue.length > rows.length) queue.splice(0, queue.length - rows.length)
    if (timer !== undefined) return
    const wait = last + paceMs - Date.now()
    if (wait <= 0) pump()
    else timer = setTimeout(pump, wait)
  }
  const runtime = rt()
  const unwatch = watchNip66(runtime.pool, relays) // source health for /sources/ and the status bar
  const sub = runtime.pool
    .subscription(relays, {
      kinds: [KIND_DISCOVERY],
      since: now(),
      ...(authors.length ? { authors } : {}),
    })
    .subscribe({
      next: (e: NostrEvent) => {
        // the relays filter by author too; a report from a monitor the visitor didn't choose is dropped here as well
        if (paused || seen.has(e.id) || (authors.length && !authors.includes(e.pubkey))) return
        if (!verifyEvent(e)) return
        seen.add(e.id)
        void Promise.resolve()
          .then(() => runtime.eventStore.add(e))
          .catch(() => {})
        const entry = entryOf(e, names, now())
        if (entry) enqueue(entry)
      },
      error: () => {},
    })
  host.dataset.liveReady = 'on'
  return () => {
    sub.unsubscribe()
    unwatch()
    clearTimeout(timer)
    stopBtn()
    delete host.dataset.wired
    delete host.dataset.liveReady
  }
}

let stops: (() => void)[] = []
let installed = false
/** Wire every strip on the page, again after each client-router swap (installs once per document). */
export function installHomeLive(doc: Document = document): void {
  if (installed) return
  installed = true
  const run = () => {
    stops.forEach((s) => s())
    stops = [...doc.querySelectorAll<HTMLElement>('[data-home-live]')]
      .filter((el) => !el.closest('.choreo-ghost')) // not a leaving page's inert copy
      .flatMap((el) => {
        const changes = el.closest('main')?.querySelector<HTMLElement>('#changes')
        const source = changes && liveSource(el)
        return [wireStrip(el), ...(source ? [wireChanges(changes, source)] : [])]
      })
  }
  run()
  doc.addEventListener('astro:page-load', run)
  doc.addEventListener('astro:before-swap', () => (stops.forEach((s) => s()), (stops = [])))
}
