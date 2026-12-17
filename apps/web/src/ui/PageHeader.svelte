<script lang="ts">
  import type { Snippet } from 'svelte'
  // Compact two-row app header (r2 #1): title + count inline with the view switcher; toolbar below.
  let {
    title,
    count,
    actions,
    toolbar,
  }: { title: string; count?: string; actions?: Snippet; toolbar?: Snippet } = $props()
</script>

<header class="page-head" data-reveal="title">
  <div class="page-head-row">
    <h1 class="px-h1">{title}</h1>
    {#if count}<span class="muted num">{count}</span>{/if}<span class="spacer"
    ></span>{#if actions}{@render actions()}{/if}
  </div>
  {#if toolbar}<div class="page-head-row" data-reveal="toolbar">{@render toolbar()}</div>{/if}
</header>

<style>
  .page-head-row {
    display: flex;
    align-items: center;
    gap: var(--sp-3, 12px);
    min-width: 0;
    flex-wrap: wrap;
  }
</style>
