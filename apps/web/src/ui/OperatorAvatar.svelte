<script lang="ts">
  // A pubkey's identicon (mockups js/core.js › identicon for a non-URL seed): the mirrored 5×5 cells in one of the
  // skin's three marks, chosen by the seed. Crisp SVG rects, so it paints at build time and without JavaScript.
  import { operatorIdent } from '../domain/operator-view'

  let { pubkey, cls = 'avatar' }: { pubkey: string; cls?: string } = $props()
  const id = $derived(operatorIdent(pubkey))
</script>

<svg
  class="{cls} op-id t{id.tone}"
  viewBox="0 0 5 5"
  shape-rendering="crispEdges"
  aria-hidden="true"
  data-seed={pubkey}
>
  {#each id.cells as [x, y] (`${x}-${y}`)}<rect {x} {y} width="1" height="1" />{/each}
</svg>

<style>
  .op-id.t0 {
    fill: var(--mark-lit);
  }
  .op-id.t1 {
    fill: var(--mark-live);
  }
  .op-id.t2 {
    fill: var(--muted);
  }
</style>
