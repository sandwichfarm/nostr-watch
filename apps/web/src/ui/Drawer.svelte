<script lang="ts">
  import type { Snippet } from 'svelte'
  let {
    open = $bindable(false),
    label,
    children,
  }: { open?: boolean; label: string; children: Snippet } = $props()
  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') open = false
  }
</script>

{#if open}
  <div class="drawer-scrim" role="presentation" onclick={() => (open = false)}></div>
  <div class="drawer" role="dialog" aria-modal="true" aria-label={label} tabindex="-1" {onkeydown}>
    <button type="button" class="btn ghost drawer-close" aria-label="close" onclick={() => (open = false)}
      >✕</button
    >
    {@render children()}
  </div>
{/if}

<style>
  .drawer-scrim {
    position: fixed;
    inset: 0;
    background: rgb(0 0 0 / 0.35);
    z-index: 50;
  }
  .drawer-close {
    position: absolute;
    top: 8px;
    right: 8px;
  }
</style>
