<script lang="ts">
  // Inline data-source switcher (mockup note #6): the same prefs keys as the preferences page.
  import { localMonitor } from '../../local/monitor.ts'
  import { onMount } from 'svelte'
  import { prefs, SOURCES, type PrefKey } from '../../prefs/index.ts'
  import { moveItem, sourceLabel, toggleItem } from '../prefs/logic.ts'

  let { health = {} as Record<string, string> } = $props()
  const store = prefs()
  let enabled = $state(store.get('sources.enabled' as PrefKey) as string[])
  let order = $state(store.get('sources.order' as PrefKey) as string[])
  let failover = $state(store.get('sources.failover' as PrefKey) as boolean)
  onMount(() =>
    store.subscribe(() => {
      enabled = store.get('sources.enabled' as PrefKey) as string[]
      order = store.get('sources.order' as PrefKey) as string[]
      failover = store.get('sources.failover' as PrefKey) as boolean
    }),
  )
</script>

<div class="src-pop" role="dialog" aria-label="data sources" data-source-pop>
  <ol>
    {#each order as s, i (s)}
      <li data-src={s}>
        <label>
          <input
            type="checkbox"
            checked={enabled.includes(s)}
            onchange={(e) => {
              store.set('sources.enabled' as PrefKey, toggleItem(enabled, s, SOURCES, true))
              e.currentTarget.checked = (store.get('sources.enabled' as PrefKey) as string[]).includes(s)
            }}
          />
          {sourceLabel(s)}
        </label>
        <span class="health" data-health={health[s] ?? 'unknown'}>{health[s] ?? '–'}</span>
        <button
          type="button"
          aria-label={`raise ${sourceLabel(s)}`}
          disabled={i === 0}
          onclick={() => store.set('sources.order' as PrefKey, moveItem(order, i, -1))}>↑</button
        >
        <button
          type="button"
          aria-label={`lower ${sourceLabel(s)}`}
          disabled={i === order.length - 1}
          onclick={() => store.set('sources.order' as PrefKey, moveItem(order, i, 1))}>↓</button
        >
      </li>
    {/each}
  </ol>
  <a href="/monitors/local/"
    >4 · local tests · {$localMonitor.stopped
      ? 'stopped'
      : $localMonitor.fallback
        ? 'fallback active'
        : $localMonitor.outage
          ? 'fallback paused'
          : !failover && $localMonitor.mode === 'fallback'
            ? 'manual'
            : $localMonitor.mode}</a
  >
  <label class="fo"
    ><input
      type="checkbox"
      checked={failover}
      onchange={(e) => store.set('sources.failover' as PrefKey, e.currentTarget.checked)}
    /> automatic failover</label
  >
  <a href="/preferences/#group-data">all source settings</a>
</div>

<style>
  .src-pop {
    display: grid;
    gap: 8px;
    padding: 12px;
    min-width: 240px;
    background: var(--surface);
    color: var(--fg);
    border-radius: var(--radius, 8px);
    box-shadow: var(--shadow-pop, 0 8px 24px rgb(0 0 0 / 0.4));
  }
  ol {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 4px;
  }
  li {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  li label {
    flex: 1;
    display: flex;
    gap: 6px;
    align-items: center;
  }
  .health {
    font-size: 11px;
    color: var(--muted, inherit);
  }
  button {
    font: inherit;
    border: 0;
    background: var(--surface-2);
    color: var(--fg);
    border-radius: 4px;
    padding: 0 6px;
    cursor: pointer;
  }
  .fo {
    display: flex;
    gap: 6px;
    align-items: center;
  }
</style>
