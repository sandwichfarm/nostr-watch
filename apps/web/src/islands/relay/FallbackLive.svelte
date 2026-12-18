<script lang="ts">
  import { onMount } from 'svelte'
  import LocalAction from '../personal/LocalAction.svelte'
  import { healthLog } from '../../sources/health-log.ts'
  import { TEST_OVERRIDES, testRelayOverride } from './test-overrides.ts'
  import { runStateChain } from '../../sources/state-chain.ts'
  import { localMonitor, localResult } from '../../local/monitor.ts'
  import RelayIdent from '../../ui/RelayIdent.svelte'
  import { prefs } from '../../prefs/store.ts'
  import { getRuntime } from '../../runtime/store.ts'
  import { ago } from '../../domain/format.ts'
  import { timeMode } from '../../prefs/modes.svelte.ts'
  import { resolveFallback, type FallbackTarget } from './relay-models'
  import { fallbackVitals, lookupChecks, relaysOf } from './checks-model'
  import { relayPath } from '../../domain/relay-path'

  /**
   * /relays/_/ and the 404 page for relay paths not in the snapshot (mockups js/pages/relay-fallback.js). Reads
   * the visitor's location (`?url=wss://…` from the 404 redirect, `?relay=/relays/…`, or the path), canonicalises
   * it through the relay-path codec (never echoing raw input), then looks it up in the visitor's source order.
   */
  let {
    live = '',
    restBase,
    cvm,
    cadence = '',
  }: {
    live?: string
    restBase?: string
    cvm?: { pubkey: string; relays: string[] }
    cadence?: string
  } = $props()
  let target = $state<FallbackTarget | null>(null)
  let phase: 'looking' | 'found' | 'none' = $state('looking')
  let vitals = $state<ReturnType<typeof fallbackVitals>>(null)
  let nips = $state<number | null>(null)
  let via = $state('')
  const local = $derived(target?.ok ? localResult($localMonitor, target.url) : undefined)

  // the site's form of a relay url (as the snapshot and the prerendered pages carry it): a relay at the host's
  // root keeps its trailing slash (`wss://nos.lol/`); one with a path doesn't
  const shown = $derived(
    target?.ok ? (/^wss?:\/\/[^/]+$/i.test(target.url) ? `${target.url}/` : target.url) : '',
  )

  const host = $derived.by(() => {
    if (!target?.ok) return ''
    try {
      return new URL(target.url).host
    } catch {
      return target.url
    }
  })

  onMount(() => {
    const params = new URLSearchParams(location.search)
    const asUrl = params.get('url')
    const fromQuery = params.get('relay')
    const path =
      asUrl && /^wss?:\/\//i.test(asUrl)
        ? (relayPath(asUrl) ?? '/relays/_/invalid')
        : fromQuery && fromQuery.startsWith('/relays/')
          ? fromQuery
          : location.pathname
    target = resolveFallback(path)
    if (!target.ok) return
    const relays = (TEST_OVERRIDES && testRelayOverride(location.search)) || relaysOf(live)
    const url = target.url
    const p = prefs()
    let revision = 0
    async function refresh() {
      const id = ++revision
      if (!p.get('table.live') || $localMonitor.blocked.has(url)) {
        phase = 'none'
        return
      }
      phase = 'looking'
      let nipCount: number | null = null
      const out = await runStateChain({
        relay: url,
        restBase,
        cvm,
        order: p.get('sources.order') as string[],
        failover: p.get('sources.failover') !== false,
        enabled: p.get('sources.enabled') as string[],
        log: healthLog(),
        nip66: async () => {
          if (!relays.length) return []
          const got = await lookupChecks(getRuntime(), relays, url)
          const result = fallbackVitals(got.checks, Math.floor(Date.now() / 1000))
          if (!result) return []
          nipCount = got.nips
          return [
            {
              url,
              state: result.state,
              lastSeen: result.last,
              seenBy: result.monitors,
              rtt: { open: result.open, read: result.read, write: null },
            },
          ]
        },
      })
      if (id !== revision) return
      const row = out.patches[0]
      if (!row) {
        phase = 'none'
        if (out.source === 'local') localMonitor.check(url, false, out.confirmLocal)
        return
      }
      via = out.source === 'nip66' ? 'nip-66' : out.source === 'rest' ? 'api' : out.source
      vitals = {
        state: row.state ?? 'stale',
        open: row.rtt?.open ?? null,
        read: row.rtt?.read ?? null,
        monitors: row.seenBy ?? 0,
        last: row.lastSeen ?? 0,
      }
      nips = nipCount ?? row.nips?.length ?? null
      phase = 'found'
    }
    const off = p.subscribe((_, keys) => {
      if (
        keys.some((key) =>
          ['table.live', 'sources.enabled', 'sources.order', 'sources.failover'].includes(key),
        )
      )
        void refresh()
    })
    void refresh()
    return () => {
      revision++
      off()
    }
  })
</script>

<div class="fallback-live" data-fallback={target ? (target.ok ? 'ok' : target.reason) : 'pending'}>
  <nav class="crumb" aria-label="breadcrumb">
    <a href="/relays/">relays</a><span class="sep" aria-hidden="true">/</span><span
      aria-current={host ? undefined : 'page'}>_</span
    >{#if host}<span class="sep" aria-hidden="true">/</span><span aria-current="page">{host}</span>{/if}
  </nav>
  <div class="notice info">
    <div>
      <div class="t">not in the build snapshot</div>
      <div class="d">
        this page is the static fallback for relays that were not prerendered. it renders from live sources
        and is marked noindex; the canonical page appears after the next build{cadence
          ? ` (every ${cadence})`
          : ''}.
      </div>
    </div>
  </div>
  {#if !target}
    <p class="muted">resolving…</p>
  {:else if !target.ok}
    <div class="empty panel">
      <div class="px-h2">
        {target.reason === 'blocked'
          ? 'local and private relays are not looked up'
          : target.reason === 'invalid'
            ? "that isn't a valid relay address"
            : 'no relay was given'}
      </div>
      <div class="row">
        <a class="btn ghost" href="/relays/">back to relays</a>
      </div>
    </div>
  {:else}
    <div class="relay-hero">
      <div class="hero-line">
        <RelayIdent url={shown} cls="avatar" />
        <h1 class="px-h1 ellipsis">{host}</h1>
      </div>
    </div>
    <code class="muted url">{shown}</code>
    <LocalAction url={shown} />
    <p class="muted" aria-live="polite">
      {phase === 'looking'
        ? 'looking this relay up…'
        : phase === 'found' && vitals
          ? `found live via ${via} · ${vitals.monitors} monitors`
          : ''}
    </p>
    {#if phase === 'looking'}
      <div class="vitals">
        {#each [0, 1, 2, 3, 4] as i (i)}<div class="tile skeleton">
            <div class="px-label">·</div>
            <div class="sk-bar"></div>
          </div>{/each}
      </div>
    {:else if phase === 'found' && vitals}
      <div class="vitals">
        {#each [['state', vitals.state], ['open ms', vitals.open ?? '—'], ['read ms', vitals.read ?? '—'], ['nips', nips ?? '—'], ['last seen', vitals.last ? ago(vitals.last * 1000, Date.now(), timeMode()) : '—']] as [k, v] (k)}
          <div class="tile">
            <div class="px-label kv-label">{k}</div>
            <div class="px-kpi">{String(v)}</div>
          </div>
        {/each}
      </div>
    {:else if local}
      <div class="vitals">
        {#each [['local status', local.outcome], ['open ms', local.open ?? '—'], ['read ms', local.read ?? '—'], ['events/h', local.events ?? '—'], ['checked', ago(local.at, Date.now(), timeMode())]] as [k, v] (k)}
          <div class="tile">
            <div class="px-label kv-label">{k}</div>
            <div class="px-kpi">{v}</div>
          </div>
        {/each}
      </div>
    {:else}
      <div class="empty panel">
        <div class="px-h2">no monitor has reported this relay</div>
        <p class="prose">
          there is no report from the available sources for this address. it may be new, private, or offline.
        </p>
        <div class="row">
          <a class="btn" href="/monitors/">choose more monitors</a>
          <a class="btn ghost" href="/relays/">back to relays</a>
        </div>
      </div>
    {/if}
  {/if}
</div>
