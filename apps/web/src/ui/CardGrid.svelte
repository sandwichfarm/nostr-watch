<script lang="ts">
  import type { Snippet } from 'svelte'
  let { min = 240, children }: { min?: number; children: Snippet } = $props()
</script>

<div class="cards" style:--card-min={`${min}px`}>{@render children()}</div>

<style>
  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--card-min)), 1fr));
    gap: var(--sp-2, 8px);
  }
  @media (max-width: 560px) {
    .cards {
      gap: 6px;
    }
  }
</style>
