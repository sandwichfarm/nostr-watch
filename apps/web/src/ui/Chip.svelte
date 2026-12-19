<script lang="ts">
  import type { Snippet } from 'svelte'
  let {
    pressed,
    onclick,
    children,
  }: { pressed?: boolean; onclick?: (e: MouseEvent) => void; children: Snippet } = $props()
</script>

{#if onclick}<button type="button" class="chip" aria-pressed={pressed} {onclick}>{@render children()}</button
  >{:else}<span class="chip">{@render children()}</span>{/if}
