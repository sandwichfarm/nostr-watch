<script lang="ts">
  import type { Snippet } from 'svelte'
  let {
    open = $bindable(false),
    label,
    trigger,
    children,
  }: { open?: boolean; label: string; trigger: Snippet; children: Snippet } = $props()
  let root: HTMLElement | undefined = $state()
  const id = `pop-${Math.random().toString(36).slice(2, 8)}`
  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Escape' && open) {
      open = false
      root?.querySelector('button')?.focus()
    }
  }
  function onfocusout(e: FocusEvent) {
    if (root && !root.contains(e.relatedTarget as Node | null)) open = false
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions (Escape/focus-out are delegated from the trigger and dialog) -->
<span class="pop-anchor" role="group" bind:this={root} {onkeydown} {onfocusout}>
  <button
    type="button"
    class="btn"
    aria-haspopup="dialog"
    aria-expanded={open}
    aria-controls={id}
    onclick={() => (open = !open)}>{@render trigger()}</button
  >
  {#if open}<div class="popover" role="dialog" aria-label={label} {id}>{@render children()}</div>{/if}
</span>

<style>
  .pop-anchor {
    position: relative;
    display: inline-flex;
  }
  .pop-anchor .popover {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    z-index: 40;
    min-width: 220px;
  }
</style>
