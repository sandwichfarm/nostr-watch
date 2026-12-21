<script lang="ts">
  import './tables.css'
  import { onMount } from 'svelte'
  import { localMonitor, MODES, summary } from '../../local/monitor.ts'
  import { modeLabel, PROBE_MODES, type Mode } from '../../local/modes.ts'
  import { probeTarget } from '../../local/targets.ts'
  import { reachable, type Probe } from '../../local/protocol.ts'
  import { prefs } from '../../prefs/store.ts'
  import { timeMode, numMode } from '../../prefs/modes.svelte.ts'
  import { ago, num } from '../../domain/format.ts'
  import { relayPath } from '../../domain/relay-path.ts'
  import { personal } from '../../personal/session.ts'
  import { formatEvery } from '../../local/every.ts'
  import RelayActions from '../../ui/RelayActions.svelte'
  import CheckEvery from './CheckEvery.svelte'
  import ListPicker from './ListPicker.svelte'
  import RelayIdent from '../../ui/RelayIdent.svelte'

  const stats = $derived(summary($localMonitor))
  const check = (url: string) => localMonitor.check(url)
  let query = $state('')
  let status = $state('all')
  let address = $state('')
  let error = $state('')
  let limit = $state(80)
  type Sort = 'url' | 'open' | 'read' | 'events' | 'at'
  let sort = $state<Sort>('at')
  let desc = $state(true)
  let now = $state(Date.now())
  $effect(() => {
    if (status === 'my network' && !$personal.network) status = 'all'
  })
  const myNetwork = $derived(new Set($personal.network?.relays.map((r) => r.url)))
  const rows = $derived.by(() => {
    const matches = [...$localMonitor.results.values()].filter(
      (p) =>
        p.url.toLowerCase().includes(query.trim().toLowerCase()) &&
        (status === 'all' ||
          (status === 'my network' ? myNetwork.has(p.url) : reachable(p) === (status === 'reachable'))),
    )
    return matches.sort((a, b) => {
      const x = a[sort]
      const y = b[sort]
      if (x == null || y == null) return Number(x == null) - Number(y == null)
      return (desc ? -1 : 1) * (x > y ? 1 : x < y ? -1 : 0)
    })
  })
  const max = $derived(Math.max(1, ...rows.slice(0, limit).map((p) => p.open ?? 0)))
  const fmt = (v: number | null) => (v === null ? '—' : num(v, numMode()))
  function reorder(key: Sort) {
    desc = sort === key ? !desc : key === 'at' || key === 'events'
    sort = key
  }
  function submit(e: SubmitEvent) {
    e.preventDefault()
    const url = probeTarget(address)
    if (!url) error = 'enter a public wss:// relay address'
    else if ($localMonitor.blocked.has(url)) error = 'this relay is on your blocked list'
    else {
      check(url)
      error = address = query = ''
      status = 'all'
    }
  }
  function time(p: Probe) {
    return ago(p.at, Math.max(now, p.at), timeMode())
  }
  const fallbackEnabled = () =>
    prefs().get('table.live') !== false && prefs().get('sources.failover') !== false
  let automatic = $state(fallbackEnabled())
  let picking = $state(false)
  let every = $state(prefs().get('local.every') as number)
  function choose(mode: Mode) {
    picking = mode === 'lists' && !picking
    if (mode !== 'lists') prefs().set('local.mode', mode)
  }
  onMount(() => {
    const off = prefs().subscribe(() => {
      automatic = fallbackEnabled()
      every = prefs().get('local.every') as number
    })
    void localMonitor.ensureCatalog()
    const timer = setInterval(() => (now = Date.now()), 10_000)
    return () => {
      off()
      clearInterval(timer)
    }
  })
</script>

<div class="vitals">
  {#each [['checked', fmt(stats.checked), ''], ['reachable', fmt(stats.reachable), 'ok-text'], ['failed / timed out', fmt(stats.failed), stats.failed ? 'warn-text' : ''], ['median open', stats.median == null ? '—' : fmt(stats.median) + ' ms', ''], ['in progress', fmt($localMonitor.active), ''], ['queued', fmt($localMonitor.pending - $localMonitor.active), '']] as [label, value, cls]}
    <div class="tile"><span class="px-label">{label}</span><span class={['px-kpi', cls]}>{value}</span></div>
  {/each}
</div>
<section class="section grid-2">
  <div class="panel">
    <div class="panel-head">
      <h2 class="px-label">supplemental local probes</h2>
      <span class="end"
        ><span class="badge" class:live={$localMonitor.fallback}
          >{!automatic
            ? 'fallback off'
            : $localMonitor.fallback
              ? 'fallback active'
              : $localMonitor.outage
                ? 'fallback paused'
                : 'fallback ready'}</span
        ></span
      >
    </div>
    <div class="mode-controls" role="group" aria-label="supplemental local probes">
      {#each PROBE_MODES as mode}
        <button
          class="chip"
          title={MODES[mode]}
          aria-pressed={$localMonitor.mode === mode}
          aria-expanded={mode === 'lists' ? picking : undefined}
          onclick={() => choose(mode)}>{modeLabel(mode)}</button
        >
      {/each}
    </div>
    <p class="muted">
      {!automatic && $localMonitor.mode === 'fallback' ? 'only when you ask' : MODES[$localMonitor.mode]}.
    </p>
    {#if picking}
      <div class="lists"><ListPicker onapply={() => (picking = false)} /></div>
    {/if}
    <div class="frequency">
      <span class="px-label">check each relay every</span>
      <CheckEvery />
    </div>
    <p class="muted">
      Results are kept between visits for {formatEvery(Math.max(1440, every))}. While live sources are
      unavailable, checks repeat after ten minutes.
    </p>
    {#if $localMonitor.remembered || ($localMonitor.outage && !$localMonitor.fallback && !$localMonitor.stopped)}
      <div class="row controls wrap">
        {#if $localMonitor.remembered}
          <span class="muted">Permission saved in this browser.</span>
          <button class="btn ghost xs" onclick={() => localMonitor.forgetPermission()}
            >ask before probing again</button
          >
        {/if}
        {#if $localMonitor.outage && !$localMonitor.fallback && !$localMonitor.stopped}
          <button class="btn xs" onclick={() => localMonitor.requestFallback()}>retry local fallback</button>
        {/if}
      </div>
    {/if}
  </div>
  <div class="panel">
    <div class="panel-head">
      <h2 class="px-label">run a check</h2>
      <span class="end"
        >{$localMonitor.mode === 'lists'
          ? `${fmt($localMonitor.listed.size)} in your lists`
          : `${fmt($localMonitor.total)} public relays`}</span
      >
    </div>
    <form onsubmit={submit} class="row">
      <input
        type="text"
        aria-label="relay address"
        placeholder="wss://relay.example"
        class="in grow"
        maxlength="512"
        autocomplete="off"
        spellcheck="false"
        bind:value={address}
      />
      <button class="btn primary" disabled={!address.trim() || ($personal.syncing && !$personal.ready)}
        >probe locally</button
      >
    </form>
    <div class="row controls wrap">
      {#if $localMonitor.pending}
        <button class="btn" onclick={() => localMonitor.stop()}>stop checks</button>
        <span class="muted">{fmt($localMonitor.pending)} remaining</span>
      {:else}
        <button
          class="btn"
          disabled={$personal.syncing && !$personal.ready}
          onclick={() => localMonitor.sweep()}
          >{$localMonitor.mode === 'lists' ? 'check my lists' : 'check all'}</button
        >
        {#if $localMonitor.stopped}
          <button class="btn ghost" onclick={() => localMonitor.resume()}>resume automatic checks</button>
        {/if}
      {/if}
      <span class="spacer"></span>
      <button class="btn ghost xs" disabled={!stats.checked} onclick={() => localMonitor.clear()}
        >clear results</button
      >
    </div>
    {#if error || $localMonitor.error}<p class="warn-text" role="alert">
        {error || $localMonitor.error}
      </p>{/if}
  </div>
</section>

<section class="section">
  <div class="row wrap filters">
    <h2 class="px-label">recent checks</h2>
    <div class="chips" role="group" aria-label="filter checks">
      {#each ['all', 'reachable', 'failed', ...($personal.network ? ['my network'] : [])] as key}
        <button class="chip" aria-pressed={status === key} onclick={() => (status = key)}>{key}</button>
      {/each}
    </div>
    <span class="spacer"></span>
    <input
      class="in"
      type="search"
      placeholder="filter relays…"
      aria-label="filter results"
      bind:value={query}
    />
  </div>
  <div class="table-wrap">
    <table class="dt personal-table local-results" aria-label="local checks">
      <thead
        ><tr>
          {#each [['url', 'relay'], ['', 'state'], ['open', 'open ms'], ['read', 'read ms'], ['events', 'events/h'], ['at', 'checked']] as [key, label]}
            <th
              scope="col"
              class:num={!!key && key !== 'url'}
              aria-sort={sort === key ? (desc ? 'descending' : 'ascending') : undefined}
            >
              {#if key}<button class="sort" onclick={() => reorder(key as Sort)}
                  >{label} {sort === key ? (desc ? '↓' : '↑') : ''}</button
                >{:else}{label}{/if}
            </th>
          {/each}
          <th scope="col"><span class="sr-only">actions</span></th>
        </tr></thead
      >
      <tbody>
        {#each rows.slice(0, limit) as p (p.url)}
          <tr>
            <td class="host"
              ><span class="row relay-name-actions"
                ><a href={relayPath(p.url)}
                  ><RelayIdent url={p.url} /><span class="ellipsis">{p.url.slice(6)}</span></a
                ><RelayActions url={p.url} /></span
              ></td
            >
            <td
              ><span
                class="state"
                class:online={p.outcome === 'online'}
                class:stale={p.outcome === 'restricted'}
                class:offline={!reachable(p)}>{p.outcome}</span
              ></td
            >
            <td class="num" data-label="open ms"
              ><span class="latency"
                >{#if p.open !== null}<span class="bar"><i style:width={`${(100 * p.open) / max}%`}></i></span
                  >{/if}{fmt(p.open)}</span
              ></td
            >
            <td class="num" data-label="read ms">{fmt(p.read)}</td>
            <td class="num" data-label="events/h">{fmt(p.events)}</td>
            <td class="num muted" data-label="checked" title={new Date(p.at).toISOString()}>{time(p)}</td>
            <td
              ><div class="row actions">
                <button
                  class="btn ghost xs"
                  disabled={$localMonitor.pending > 0 && localMonitor.busy(p.url)}
                  onclick={() => check(p.url)}>recheck</button
                >
              </div></td
            >
          </tr>
        {:else}
          <tr
            ><td colspan="7"
              ><div class="empty">
                {#if stats.checked}no checks match your filters
                {:else if $localMonitor.pending}checking relays…
                {:else}<strong>no checks yet</strong><span
                    >probe a relay above or choose a supplemental mode</span
                  >{/if}
              </div></td
            ></tr
          >
        {/each}
      </tbody>
    </table>
  </div>
  {#if rows.length > limit}<button class="btn controls" onclick={() => (limit += 80)}>show more</button>{/if}
  <p class="muted">
    Open measures the WebSocket handshake. Read measures the first reply. Events/h is the relay’s optional
    count for the last hour. A failed test describes this connection only.
  </p>
</section>

<style>
  .mode-controls {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }
  .lists {
    max-width: 320px;
    margin-top: 10px;
    padding: 6px;
    border: 1px solid var(--border);
    border-radius: var(--radius-s);
  }
  .frequency {
    display: grid;
    gap: 6px;
    margin-top: 14px;
  }
  .panel-head {
    min-height: 22px;
    flex-wrap: wrap;
  }
  p {
    margin: 10px 0 0;
    font-size: 12px;
  }
  .controls {
    margin-top: 10px;
  }
  .filters {
    margin-bottom: 10px;
  }
  .sort {
    all: unset;
    cursor: pointer;
  }
  .sort:focus-visible {
    outline: 2px solid var(--live);
  }
  .local-results tbody tr {
    cursor: default;
  }
  .local-results td.host a {
    max-width: 340px;
  }
  .latency {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 10px;
  }
  .bar {
    display: block;
    width: clamp(50px, 8 * var(--vw), 126px);
    height: 5px;
    margin-right: auto;
    background: var(--surface-2);
  }
  .bar i {
    display: block;
    background: var(--primary);
    height: 100%;
  }
  .actions {
    justify-content: flex-end;
  }
  @media (max-width: 559px) {
    .filters .in {
      width: 100%;
    }
  }
</style>
