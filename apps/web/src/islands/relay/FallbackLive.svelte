<script lang="ts">
  import { onMount } from 'svelte'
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
   * it through the relay-path codec (never echoing raw input), then looks the relay up live in the NIP-66 relays.
   */
  let { live = '', cadence = '' }: { live?: string; cadence?: string } = $props()
  let target = $state<FallbackTarget | null>(null)
  let phase: 'looking' | 'found' | 'none' = $state('looking')
  let vitals = $state<ReturnType<typeof fallbackVitals>>(null)
  let nips = $state(0)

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
    const relays = relaysOf(live)
    const sources = prefs().get('sources.enabled') as string[]
    if (!relays.length || !sources.includes('nip66')) {
      phase = 'none'
      return
    }
    let rt: ReturnType<typeof getRuntime>
    try {
      rt = getRuntime()
    } catch {
      phase = 'none' // no runtime, no live lookup: say so instead of waiting
      return
    }
    let alive = true
    void lookupChecks(rt, relays, target.url).then((got) => {
      if (!alive) return
      vitals = fallbackVitals(got.checks, Math.floor(Date.now() / 1000))
      nips = got.nips
      phase = vitals ? 'found' : 'none'
    })
    return () => (alive = false)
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
    <p class="muted" aria-live="polite">
      {phase === 'looking'
        ? 'looking this relay up live via nip-66…'
        : phase === 'found' && vitals
          ? `found live via nip-66 · ${vitals.monitors} monitors`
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
        {#each [['state', vitals.state], ['open ms', vitals.open ?? '—'], ['read ms', vitals.read ?? '—'], ['nips', nips], ['last seen', ago(vitals.last * 1000, Date.now(), timeMode())]] as [k, v] (k)}
          <div class="tile">
            <div class="px-label kv-label">{k}</div>
            <div class="px-kpi">{String(v)}</div>
          </div>
        {/each}
      </div>
    {:else}
      <div class="empty panel">
        <div class="px-h2">no monitor has reported this relay</div>
        <p class="prose">
          none of the monitors you use has published a NIP-66 observation for this address in the last 30
          days. it may be new, private, or offline.
        </p>
        <div class="row">
          <a class="btn" href="/monitors/">choose more monitors</a>
          <a class="btn ghost" href="/relays/">back to relays</a>
        </div>
      </div>
    {/if}
  {/if}
</div>
