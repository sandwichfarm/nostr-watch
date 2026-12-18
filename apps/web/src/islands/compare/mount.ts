/**
 * Mounts the comparison into `[data-compare-island]` and again after each ClientRouter swap. No `client:*`
 * directive: those inject inline scripts, which the static CSP blocks (islands/relay/mount.ts has the pattern).
 */
import { flushSync, mount, unmount } from 'svelte'
import { adoptLate } from '../../motion/router'
import { prefs } from '../../prefs/store.ts'
import { liveAuthors, parseFill, parseFreqs } from '../../sources/monitors.ts'
import { relaysOf } from '../relay/checks-model.ts'
import { TEST_OVERRIDES, testRelayOverride } from '../relay/test-overrides.ts'
import CompareView from './CompareView.svelte'

const live = new Map<Element, ReturnType<typeof mount>>()

export function mountCompare(root: ParentNode = document): void {
  for (const el of root.querySelectorAll<HTMLElement>('[data-compare-island]')) {
    if (live.has(el) || el.closest('.choreo-ghost')) continue // never into a leaving page's inert copy
    const d = el.dataset
    const at = Number(d.snapshotAt)
    el.replaceChildren()
    live.set(
      el,
      mount(CompareView, {
        target: el,
        props: {
          sources: {
            snapshotAt: Number.isInteger(at) && at > 1e9 ? at : 0,
            freqs: parseFreqs(d.monitorFreqs),
            live: (TEST_OVERRIDES && testRelayOverride(location.search)) || relaysOf(d.live),
            indexers: relaysOf(d.indexers),
            monitors: liveAuthors(
              [],
              (d.monitors ?? '').split(',').filter(Boolean),
              parseFill(d.monitorFill),
              prefs().get('monitors.minActive'),
            ),
            restBase: d.rest,
          },
        },
      }),
    )
    flushSync()
    adoptLate(el)
  }
}

export function installCompare(): void {
  mountCompare()
  document.addEventListener('astro:before-swap', () => {
    for (const m of live.values()) void unmount(m)
    live.clear()
  })
  document.addEventListener('astro:page-load', () => mountCompare())
}
