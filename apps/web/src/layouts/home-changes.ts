// The home page's recent changes, live: the build renders the last 24 hours it could read, and this asks the live
// relays for the same thing (the checks with a `C` tag, snapshot/changes.ts) and keeps the request open, so a change
// shows as soon as its monitor publishes it. A relay the live events speak for is shown from them; the build's other
// rows stay while they are inside the range. With no live events the build's rows are left as they are.
import type { NostrEvent } from 'applesauce-core/helpers'
import { verifyEvent } from 'applesauce-core/helpers/event'
import { getRuntime, type Runtime } from '../runtime/store.ts'
import { retargetActions } from '../islands/personal/relay-actions.ts'
import { CHANGE_RANGE_S, changesFilter, changeTags, deriveChanges } from '../snapshot/changes.ts'
import { MAX_CHANGE_ROWS, noChanges, recentChanges, type ChangeRow } from '../domain/home-view.ts'
import { softwareFamily } from '../domain/software-view.ts'
import { normalizeRelayUrl, relayPath } from '../domain/relay-path.ts'
import { relayTint } from '../domain/pastel.ts'
import { ago } from '../domain/format.ts'
import { timeMode } from '../prefs/modes.ts'
import type { LiveSource } from './home-live.ts'

/** Stored events arrive together: they are painted once. */
export const SETTLE_MS = 150
/** Stored events asked of each relay: far more than a day of changes, and a bound on one that ignores the tag filter. */
const LIMIT = 500

/** Write a relay's changes into a row cloned from the template (layouts/ChangeRow.astro). Text only. */
export function paintChange(line: HTMLElement, row: ChangeRow, now: number): void {
  const link = line.querySelector<HTMLAnchorElement>('a.change')
  const host = line.querySelector<HTMLElement>('.rc')
  const what = line.querySelector<HTMLElement>('.what')
  const time = line.querySelector('time')
  if (!link || !host || !what || !time) return
  const doc = line.ownerDocument
  line.dataset.url = row.url
  line.dataset.at = String(row.at)
  link.href = relayPath(row.url) ?? `/relays/_/?url=${encodeURIComponent(row.url)}`
  host.textContent = row.host
  const t = relayTint(row.url)
  host.style.setProperty('--rc-h', String(t.h))
  host.style.setProperty('--rc-j', t.j.toFixed(3))
  what.replaceChildren(
    ...row.parts.map((p, i) => {
      const part = doc.createElement('span')
      const label = doc.createElement('span')
      part.title = p.title
      label.className = 'muted'
      label.textContent = p.label
      part.append(i > 0 ? ' · ' : '', label, ` ${p.text}`)
      return part
    }),
  )
  time.dateTime = new Date(row.at * 1000).toISOString()
  time.textContent = ago(row.at * 1000, now * 1000, timeMode())
  const actions = line.querySelector<HTMLElement>('[data-relay-actions]')
  if (actions) retargetActions(actions, row.url)
}

/** Keep one changes panel current. Returns a stop function. */
export function wireChanges(
  panel: HTMLElement,
  source: LiveSource,
  rt: () => Runtime = getRuntime,
  now: () => number = () => Math.floor(Date.now() / 1000),
): () => void {
  const blank = panel.querySelector('template')?.content.querySelector<HTMLElement>('.mover-line')
  const none = panel.querySelector<HTMLElement>('.none')
  if (!blank || !none) return () => {}
  const doc = panel.ownerDocument
  const keyOf = (url: string | undefined) => normalizeRelayUrl(url)
  const lines = () => [...panel.querySelectorAll<HTMLElement>(':scope > .mover-line')]
  /** relay → its row; the build's rows are already there */
  const shown = new Map(lines().map((el) => [keyOf(el.dataset.url) ?? '', el]))
  const events = new Map<string, NostrEvent>()
  const wanted = (pk: string) => !source.authors.length || source.authors.includes(pk)
  let timer: ReturnType<typeof setTimeout> | undefined

  const paint = () => {
    timer = undefined
    const at = now()
    const spokenFor = new Set<string | null>()
    for (const [id, e] of events)
      if (e.created_at < at - CHANGE_RANGE_S) events.delete(id)
      else spokenFor.add(keyOf(e.tags.find((t) => t[0] === 'r')?.[1]))
    const live = recentChanges(
      deriveChanges({ events: [...events.values()], monitors: { has: wanted }, now: at, url: keyOf }),
      softwareFamily,
    )
    for (const [url, el] of shown)
      if (spokenFor.has(url) || Number(el.dataset.at) < at - CHANGE_RANGE_S) {
        if (!live.some((r) => r.url === url)) shown.delete(url)
      }
    for (const row of live) {
      const el = shown.get(row.url) ?? (doc.importNode(blank, true) as HTMLElement)
      paintChange(el, row, at)
      shown.set(row.url, el)
    }
    const order = [...shown]
      .sort(([a, x], [b, y]) => Number(y.dataset.at) - Number(x.dataset.at) || (a < b ? -1 : 1))
      .slice(0, MAX_CHANGE_ROWS)
      .map(([, el]) => el)
    const focused = panel.contains(doc.activeElement) ? (doc.activeElement as HTMLElement) : null
    for (const el of lines()) if (!order.includes(el)) el.remove()
    order.forEach((el, i) => {
      if (panel.children[i] !== el) panel.insertBefore(el, panel.children[i] ?? null)
    })
    // a row that moved drops the focus it had
    if (focused?.isConnected && doc.activeElement !== focused) focused.focus({ preventScroll: true })
    none.hidden = order.length > 0
    if (!order.length) none.querySelector('.grow')!.textContent = noChanges([])
  }

  const sub = rt()
    .pool.subscription(source.relays, {
      ...changesFilter(now()),
      limit: LIMIT,
      ...(source.authors.length ? { authors: source.authors } : {}),
    })
    .subscribe({
      next: (e: NostrEvent) => {
        if (events.has(e.id) || !wanted(e.pubkey) || !changeTags(e.tags).length || !verifyEvent(e)) return
        events.set(e.id, e)
        timer ??= setTimeout(paint, SETTLE_MS)
      },
      error: () => {},
    })
  return () => {
    sub.unsubscribe()
    clearTimeout(timer)
  }
}
