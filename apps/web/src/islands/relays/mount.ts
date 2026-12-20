import { adoptLate } from '../../motion/router'
/**
 * Mounts the relays island into `[data-relays-island]` placeholders. Astro `client:*` directives
 * inject inline scripts that the static CSP blocks, so this module is bundled same-origin
 * (pattern from islands/relay/mount.ts) and re-runs after each ClientRouter swap.
 * Rows come from the page's own data.json twin, sanitized through table/row.ts.
 */
import { flushSync, mount, unmount } from 'svelte'
import RelaysView from './RelaysView.svelte'
import { toRows } from '../../table/row.ts'
import { liveAuthors, parseFill, parseFreqs } from '../../sources/monitors.ts'
import { liveRelaysOf, parseCvm } from '../../sources/browser-config.ts'
import { prefs } from '../../prefs/store.ts'
import { TEST_OVERRIDES, testRelayOverride } from '../relay/test-overrides.ts'

type Mounted = ReturnType<typeof mount>
const live = new Map<Element, Mounted>()
// Only the immutable build rows can be reused across soft navigations. Every
// mount still performs its own live catch-up with the current monitor selection.
let snapshot: { src: string; at: number; rows: ReturnType<typeof toRows> } | undefined

/** a unix time in seconds (2001…2286), else 0 */
const secondsOf = (raw: string | undefined): number => {
  const n = Number(raw)
  return Number.isInteger(n) && n > 1e9 && n < 1e10 ? n : 0
}
const intOf = (raw: string | undefined, fallback: number): number => {
  const n = Number(raw)
  return Number.isInteger(n) && n > 0 && n < 1e7 ? n : fallback
}

export async function mountRelaysIslands(
  root: ParentNode = document,
  load: typeof fetch = fetch,
): Promise<number> {
  let n = 0
  for (const el of root.querySelectorAll<HTMLElement>('[data-relays-island]')) {
    if (el.closest('.choreo-ghost')) continue // a leaving page's inert copy (motion/router › snapshot)
    if (live.has(el)) continue
    const src = el.dataset.src ?? 'data.json'
    if (!/^[a-z0-9/_.-]+$/i.test(src)) continue // same-origin relative paths only
    try {
      const snapshotAt = secondsOf(el.dataset.snapshotAt)
      const path = snapshotAt && new URL(src, el.baseURI).href
      let relays = path && snapshot?.src === path && snapshot.at === snapshotAt ? snapshot.rows : null
      if (!relays) {
        const res = await load(src)
        const body = (await res.json()) as { data?: unknown; snapshotAt?: number }
        // Navigation may have detached the old host while the data twin was in flight.
        if (!el.isConnected || live.has(el)) continue
        relays = toRows(body.data)
        if (path && relays.length && body.snapshotAt === snapshotAt)
          snapshot = { src: path, at: snapshotAt, rows: relays }
      }
      if (!relays.length) continue
      el.replaceChildren()
      live.set(
        el,
        mount(RelaysView, {
          target: el,
          props: {
            relays,
            // a test build may point the live layer at a loopback mock relay (?nw-test-relay); production refuses it
            liveRelays:
              (TEST_OVERRIDES && testRelayOverride(location.search)) || liveRelaysOf(el.dataset.live),
            // automatic selection: the defaults, topped up to `monitors.minActive` active monitors
            defaultMonitors: liveAuthors(
              [],
              (el.dataset.monitors ?? '').split(','),
              parseFill(el.dataset.monitorFill),
              prefs().get('monitors.minActive'),
            ),
            freqs: parseFreqs(el.dataset.monitorFreqs),
            snapshotAt,
            restBase: /^https:\/\/[a-z0-9.-]+(:\d+)?(\/[a-z0-9/._-]*)?$/i.test(el.dataset.rest ?? '')
              ? el.dataset.rest
              : undefined,
            cvm: parseCvm(el.dataset.cvm),
            pool: intOf(el.dataset.pool, 8),
            total: intOf(el.dataset.total, relays.length),
          },
        }),
      )
      flushSync() // onMount and its first render run now, so the enter adopts the island's real DOM
      adoptLate(el)
      n++
    } catch {
      /* keep the static table */
    }
  }
  return n
}

export function installRelaysIslands(): void {
  void mountRelaysIslands()
  document.addEventListener('astro:before-swap', () => {
    for (const [, m] of live) void unmount(m)
    live.clear()
  })
  document.addEventListener('astro:page-load', () => void mountRelaysIslands())
}
