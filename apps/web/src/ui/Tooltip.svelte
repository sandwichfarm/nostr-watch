<script lang="ts">
  import type { Snippet } from 'svelte'
  let { text, children }: { text: string; children: Snippet } = $props()
  const id = `tip-${Math.random().toString(36).slice(2, 8)}`
</script>

<span class="tip-anchor" aria-describedby={id}
  >{@render children()}<span role="tooltip" {id} class="tip">{text}</span></span
>

<style>
  .tip-anchor {
    position: relative;
  }
  .tip {
    position: absolute;
    bottom: calc(100% + 4px);
    left: 50%;
    translate: -50% 0;
    white-space: nowrap;
    padding: 4px 6px;
    border-radius: var(--radius-s, 4px);
    background: var(--ovl-bg, var(--surface));
    color: var(--fg);
    font-size: 11px;
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.12s;
    z-index: 60;
  }
  .tip-anchor:hover .tip,
  .tip-anchor:focus-within .tip {
    opacity: 1;
  }
</style>
