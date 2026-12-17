<script lang="ts">
  import type { Snippet } from 'svelte'
  // A section: label lives in the panel's own header row (no floating labels, r2 #18).
  let {
    title,
    end,
    surface = false,
    children,
  }: { title?: string; end?: Snippet; surface?: boolean; children: Snippet } = $props()
</script>

<section class="panel" class:surface data-reveal="card">
  {#if title || end}
    <header class="panel-head">
      {#if title}<h2 class="px-label">{title}</h2>{/if}{#if end}<span class="end">{@render end()}</span>{/if}
    </header>
  {/if}
  {@render children()}
</section>
