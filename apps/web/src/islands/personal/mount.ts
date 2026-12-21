import { flushSync, mount, unmount } from 'svelte'
import { get } from 'svelte/store'
import { localMonitor } from '../../local/monitor.ts'
import { personal } from '../../personal/session.ts'
import { prefs } from '../../prefs/store.ts'
import { getRuntime } from '../../runtime/store.ts'
import { nip66Since, runStateChain } from '../../sources/state-chain.ts'
import { liveAuthors } from '../../sources/monitors.ts'
import { patchesFrom30166 } from '../../sources/nip66.ts'
import { parseCvm } from '../../sources/browser-config.ts'
import { healthLog } from '../../sources/health-log.ts'
import { verifyEvent } from 'applesauce-core/helpers/event'
import Account from './Account.svelte'
import { listAction, listTriggers } from './list-action.ts'
import LocalAction from './LocalAction.svelte'
import { installRelayMarks } from './relay-marks.ts'
import { probeTarget } from '../../local/targets.ts'
import { dVariants } from '../relay/checks-model.ts'
import { TEST_OVERRIDES, testRelayOverride } from '../relay/test-overrides.ts'

/** Signed-in visitors may never open /relays/. Run the same fallback decision for their network. */
function watchSources(header: HTMLElement) {
  let lastOwner = ''
  let lookup: AbortController | undefined
  function refresh() {
    lookup?.abort()
    const main = document.querySelector('main:not(.choreo-ghost)')
    // The directory and the page for an unknown address each run their own source lookup.
    if (!main || main.querySelector('[data-relays-island], [data-nf-live], [data-fallback-live]')) return
    const state = get(localMonitor)
    const relay = main.querySelector<HTMLElement>('[data-local-relay]')
    const url = relay ? probeTarget(relay.dataset.localRelay) : undefined
    if (relay && (!url || state.blocked.has(url))) return
    if (!url && !lastOwner && !state.fallback && location.pathname !== '/monitors/local/') return
    const p = prefs()
    if (!p.get('table.live')) return localMonitor.useFallback(false)
    const live =
      (TEST_OVERRIDES && testRelayOverride(location.search)) ||
      (header.dataset.live ?? '').split(',').flatMap((r) => probeTarget(r) ?? [])
    const defaults = document.querySelector<HTMLElement>('[data-mon-seg]')?.dataset.monitors?.split(',') ?? []
    const authors = liveAuthors(p.get('monitors.selected'), defaults)
    lookup = new AbortController()
    const { signal } = lookup
    void runStateChain({
      signal,
      relay: url ?? undefined,
      hasSnapshot: !!url,
      restBase: header.dataset.rest,
      cvm: parseCvm(header.dataset.cvm),
      enabled: p.get('sources.enabled') as string[],
      order: p.get('sources.order') as string[],
      failover: p.get('sources.failover') !== false,
      nip66: nip66Since(
        getRuntime().pool,
        live,
        authors,
        Math.floor(Date.now() / 1000) - 3600,
        (events) => patchesFrom30166(events, Math.floor(Date.now() / 1000)),
        verifyEvent,
        8000,
        { limit: 1, ...(url ? { '#d': dVariants(url) } : {}) },
      ),
      log: healthLog(),
    }).then((out) => {
      if (signal.aborted || !main.isConnected || main.classList.contains('choreo-ghost')) return
      if (relay && url) {
        if (!relay.isConnected || !main.contains(relay)) return
        if (out.source === 'local') localMonitor.check(url, false, out.confirmLocal)
        else if (!get(localMonitor).fallback) localMonitor.useFallback(false)
        return
      }
      localMonitor.useFallback(out.source === 'local', out.confirmLocal)
    })
  }
  personal.subscribe(({ network }) => {
    const owner = network?.profile.pubkey ?? ''
    if (lastOwner === owner) return
    lastOwner = owner
    refresh()
  })
  prefs().subscribe((_, keys) => {
    if (
      keys.some((k) =>
        ['table.live', 'sources.enabled', 'sources.order', 'sources.failover', 'monitors.selected'].includes(
          k,
        ),
      )
    )
      refresh()
  })
  document.addEventListener('astro:before-swap', () => lookup?.abort())
  document.addEventListener('astro:page-load', () => {
    if (
      location.pathname === '/monitors/local/' ||
      document.querySelector('main:not(.choreo-ghost) [data-local-relay]')
    )
      refresh()
  })
  setInterval(() => {
    if (!document.hidden) refresh()
  }, 5 * 60_000)
  refresh()
}

export function installPersonal() {
  const header = document.querySelector<HTMLElement>('[data-account-slot]')
  if (!header || header.hasAttribute('data-hydrated')) return
  header.dataset.hydrated = ''
  // The native popover records a press even before this deferred module loads.
  const loading = header.querySelector<HTMLElement>('#account-loading')
  const initialOpen = !!loading?.showPopover && loading.matches(':popover-open')
  const initialAction = listAction(document.activeElement?.closest<HTMLElement>(listTriggers))
  header.replaceChildren()
  mount(Account, {
    target: header,
    props: { indexers: (header.dataset.indexers ?? '').split(','), initialOpen, initialAction },
  })
  watchSources(header)
  installRelayMarks()
  let current: ReturnType<typeof mount> | undefined
  let generation = 0
  const load = async () => {
    const target = document.querySelector<HTMLElement>(
      'main:not(.choreo-ghost) :is([data-personal-page], [data-local-relay])',
    )
    if (!target || target.closest('.choreo-ghost') || current) return
    const page = target.dataset.personalPage
    const gen = ++generation
    const url = target.dataset.localRelay
    if (url) {
      const queued = target.querySelector('[data-probe-now][data-queued-click]')
      target.replaceChildren()
      current = mount(LocalAction, { target, props: { url } })
      if (queued) localMonitor.check(url)
    } else {
      const component =
        page === 'local' ? await import('./LocalPage.svelte') : await import('./NetworkPage.svelte')
      if (gen !== generation || !target.isConnected) return
      target.replaceChildren()
      current = mount(component.default, { target })
    }
    flushSync()
  }
  document.addEventListener('astro:before-swap', () => {
    generation++
    localMonitor.cancelPending()
    if (current) void unmount(current)
    current = undefined
  })
  document.addEventListener('astro:page-load', () => void load())
  void load()
}
