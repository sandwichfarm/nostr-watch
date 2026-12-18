<script lang="ts">
  import { onMount } from 'svelte'
  import { localMonitor, localResult } from '../../local/monitor.ts'
  import { probeTarget } from '../../local/targets.ts'
  import { reachable } from '../../local/protocol.ts'
  import { ago } from '../../domain/format.ts'
  import { timeMode } from '../../prefs/modes.svelte.ts'
  import AddButton from './AddButton.svelte'

  let { url }: { url: string } = $props()
  const result = $derived(localResult($localMonitor, url))
  const target = $derived(probeTarget(url))
  const blocked = $derived(!target || $localMonitor.blocked.has(target))
  const working = $derived.by(() => {
    void $localMonitor.pending
    return localMonitor.busy(url)
  })
  let action: HTMLDivElement
  // Keep the overview's monitor tile and RTT comparison in step with the per-monitor checks.
  $effect(() => {
    const main = action?.closest('main')
    if (!main) return
    const current = result
    for (const row of main.querySelectorAll<HTMLElement>('[data-local-breakdown]')) {
      row.hidden = !current
      if (!current) continue
      const value = row.dataset.localBreakdown === 'read' ? current.read : current.open
      row.querySelector<HTMLElement>('.bar i')!.style.width =
        Math.min(100, (100 * (value ?? 0)) / Number(row.dataset.scale)) + '%'
      row.querySelector('[data-local-ms]')!.textContent = value === null ? current.outcome : `${value} ms`
      const time = row.querySelector('[data-local-time]')
      if (time) time.textContent = ago(current.at, Date.now(), timeMode())
    }
    const count = main.querySelector<HTMLElement>('[data-local-count]')
    if (!count) return
    const total = main.querySelector<HTMLElement>('[data-local-total]')!
    const indicator = main.querySelector<HTMLElement>('[data-local-indicator]')!
    const active = !!current || $localMonitor.fallback || $localMonitor.mode !== 'fallback'
    count.textContent = String(Number(count.dataset.localCount) + Number(!!current))
    total.textContent = '/' + (Number(total.dataset.localTotal) + Number(active))
    indicator.hidden = !active
    indicator.classList.toggle('on', !!current)
  })
  onMount(() => {
    localMonitor.visit(url)
    return () => localMonitor.visit()
  })
</script>

<div class="local-action row" bind:this={action}>
  <AddButton {url} label />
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
