<script lang="ts">
  import type { Snippet } from 'svelte'
  // Paired panels share the row height (r2 #17): grid stretch; children fill.
  let { children }: { children: Snippet } = $props()
</script>

<div class="panel-row">{@render children()}</div>

<style>
  .panel-row {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr));
    gap: var(--sp-4, 16px);
    align-items: stretch;
  }
  .panel-row > :global(*) {
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
</style>
