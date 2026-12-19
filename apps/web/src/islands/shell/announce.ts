// Live announcements (preferences › accessibility › live announcements): what screen readers hear when a live
// table changes. off: nothing; polite ("summary"): one summary per burst, at most one every THROTTLE_MS;
// all ("every change"): each batch's changes as they land. One visually hidden polite region per page, created
// here with createElement and filled with textContent (never markup).

export type AnnounceLevel = 'off' | 'polite' | 'all'
export type LiveChange = {
  host: string
  state?: string | null
  /** the state before this change, to count what went offline or came back */
  was?: string | null
  open?: number | null
}

export const REGION_ID = 'nw-live-announcer'
export const THROTTLE_MS = 5000

/** The page's live region (re-created after a navigation swapped the body). */
export function region(doc: Document): HTMLElement {
  let el = doc.getElementById(REGION_ID)
  if (!el) {
    el = doc.createElement('div')
    el.id = REGION_ID
    el.className = 'sr-only'
    el.setAttribute('aria-live', 'polite')
    el.setAttribute('aria-atomic', 'true')
    doc.body.append(el)
  }
  return el
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** "3 relays updated · 1 went offline · 1 came online" */
export function summary(changes: readonly LiveChange[]): string {
  const hosts = new Map<string, LiveChange>()
  let off = 0
  let on = 0
  for (const c of changes) {
    hosts.set(c.host, c)
    if (c.was && c.state && c.was !== c.state) {
      if (c.state === 'offline') off++
      else if (c.was === 'offline') on++
    }
  }
  const parts = [`${plural(hosts.size, 'relay')} updated`]
  if (off) parts.push(`${off} went offline`)
  if (on) parts.push(`${on} came online`)
  return parts.join(' · ')
}

/** "relay.damus.io: online, open 120 ms" */
export function detail(c: LiveChange): string {
  const bits = [c.state, c.open != null ? `open ${Math.round(c.open)} ms` : null].filter(Boolean)
  return bits.length ? `${c.host}: ${bits.join(', ')}` : `${c.host} updated`
}

export function createAnnouncer({
  doc = document,
  level,
  now = () => Date.now(),
  throttleMs = THROTTLE_MS,
  timer = (fn: () => void, ms: number) => setTimeout(fn, ms),
}: {
  doc?: Document
  level: () => AnnounceLevel
  now?: () => number
  throttleMs?: number
  timer?: (fn: () => void, ms: number) => unknown
}) {
  let pending: LiveChange[] = []
  let last = -Infinity
  let scheduled = false
  const say = (text: string) => {
    region(doc).textContent = text
    last = now()
  }
  const flush = () => {
    scheduled = false
    if (!pending.length || level() !== 'polite') return void (pending = [])
    say(summary(pending))
    pending = []
  }
  return {
    report(changes: readonly LiveChange[]) {
      const l = level()
      if (l === 'off' || !changes.length) return
      if (l === 'all') return say(changes.map(detail).join('; '))
      pending.push(...changes)
      if (scheduled) return
      const wait = last + throttleMs - now()
      if (wait <= 0) flush()
      else {
        scheduled = true
        timer(flush, wait)
      }
    },
  }
}

/** The app's announcer: the level comes from the prefs store, read at each report. */
export function appAnnouncer(get: (key: 'a11y.announce') => unknown, doc: Document = document) {
  return createAnnouncer({
    doc,
    level: () => {
      const v = get('a11y.announce')
      return v === 'off' || v === 'all' ? v : 'polite'
    },
  })
}
