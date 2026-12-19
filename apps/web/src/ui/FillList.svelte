<script lang="ts" generics="T">
  import type { Snippet } from 'svelte'
  // Shows as many whole rows as fit the available height (no dead space, r2 #17).
  let { items, rowHeight = 32, row }: { items: T[]; rowHeight?: number; row: Snippet<[T, number]> } = $props()
  let height = $state(0)
  const fit = $derived(height > 0 ? Math.max(1, Math.floor(height / rowHeight)) : items.length)
  const shown = $derived(items.slice(0, fit))
</script>

<ul class="fill-list" bind:clientHeight={height} style:--row-h={`${rowHeight}px`}>
  {#each shown as item, i (i)}<li>{@render row(item, i)}</li>{/each}
</ul>

<style>
  .fill-list {
    flex: 1 1 auto;
    min-height: 0;
    overflow: hidden;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .fill-list li {
    height: var(--row-h);
    display: flex;
    align-items: center;
    border-bottom: 1px solid var(--rule);
  }
</style>
