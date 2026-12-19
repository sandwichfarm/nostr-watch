<script lang="ts">
  import type { Snippet } from 'svelte'
  // A section: label lives in the panel's own header row (no floating labels, r2 #18).
  let {
    title,
    end,
    surface = false,
    flush = false,
    section = false,
    children,
  }: {
    title?: string
    end?: Snippet
    surface?: boolean
    /** mockup .panel.flush: no padding, the head carries the inset and a rule */
    flush?: boolean
    /** mockup .panel.section: the section-gap above it */
    section?: boolean
    children: Snippet
  } = $props()
</script>

<section class="panel" class:surface class:flush class:section data-reveal="card">
  {#if title || end}
    <header class="panel-head">
      {#if title}<h2 class="px-label">{title}</h2>{/if}{#if end}<span class="end">{@render end()}</span>{/if}
    </header>
  {/if}
  {@render children()}
</section>
