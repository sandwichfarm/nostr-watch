<script lang="ts">
  import { onMount } from 'svelte'
  import { localMonitor, localResult } from '../../local/monitor.ts'
  import { probeTarget } from '../../local/targets.ts'
  import { reachable } from '../../local/protocol.ts'
  import { ago } from '../../domain/format.ts'
  import { timeMode } from '../../prefs/modes.svelte.ts'
  import { applyMeasurements } from './measurements.ts'
  import RelayActions from '../../ui/RelayActions.svelte'

  let { url }: { url: string } = $props()
  const result = $derived(localResult($localMonitor, url))
  const target = $derived(probeTarget(url))
  const blocked = $derived(!target || $localMonitor.blocked.has(target))
  const working = $derived.by(() => {
    void $localMonitor.pending
    return localMonitor.busy(url)
  })
  let action: HTMLDivElement
  // The static overview and checks page keep their build-time markup.
  $effect(() => {
    const main = action?.closest('[data-local-relay]')?.closest('main')
    if (main) applyMeasurements(main, url, $localMonitor)
  })
  onMount(() => {
    localMonitor.visit(url)
    return () => localMonitor.visit()
  })
</script>

<div class="local-action row" bind:this={action}>
  <RelayActions {url} label />
  {#if !blocked}
    <button
      class="btn xs"
      data-probe-now={typeof window === 'undefined' ? '' : undefined}
      disabled={working}
      onclick={() => localMonitor.check(url)}
      title="check this relay directly. it will see your IP address."
      >{working ? 'checking…' : result ? 'check again' : 'probe locally'}</button
    >
  {/if}
  {#if result}
    <span class="muted">checked by <a href="/monitors/local/">local tests</a></span>
    <span class="state" class:online={reachable(result)} class:offline={!reachable(result)}
      >{result.outcome}</span
    >
    {#if result.open !== null}<span>{result.open} ms open</span>{/if}
    {#if result.read !== null}<span>{result.read} ms read</span>{/if}
    {#if result.events !== null}<span>{result.events.toLocaleString()} events/h</span>{/if}
    <span class="muted">{ago(result.at, Date.now(), timeMode())}</span>
  {:else if blocked}
    <span class="muted">{target ? 'in your blocked list' : 'local tests need a public wss:// address'}</span>
  {:else if $localMonitor.error}
    <span role="status" class="warn-text">{$localMonitor.error}</span>
  {:else}
    <a class="muted" href="/monitors/local/">local tests</a>
  {/if}
</div>

<style>
  .local-action {
    flex-wrap: wrap;
    font-size: 12px;
    gap: 8px;
  }
</style>
