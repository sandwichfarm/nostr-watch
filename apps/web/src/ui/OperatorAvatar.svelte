<script lang="ts">
  // An operator's profile picture when the build copied one (scripts/relay-media.ts, same-origin WebP), else, or if
  // the copy fails to load, the pubkey's identicon (mockups js/core.js › identicon for a non-URL seed): the
  // mirrored 5×5 cells in one of the skin's three marks, chosen by the seed. Crisp SVG rects, so it paints at build
  // time and without JavaScript.
  import { operatorIdent } from '../domain/operator-view'

  let { pubkey, src = null, cls = 'avatar' }: { pubkey: string; src?: string | null; cls?: string } = $props()
  let failed = $state(false)
  $effect(() => {
    void src
    failed = false
  })
  // attached, not `onerror`: server rendering would write that as an inline handler, which the page's policy blocks
  const onFail = (img: HTMLImageElement) => {
    const fail = () => (failed = true)
    img.addEventListener('error', fail)
    return () => img.removeEventListener('error', fail)
  }
  const id = $derived(operatorIdent(pubkey))
</script>

{#if src && !failed}
  <img
    class="{cls} relay-icon"
    {src}
    alt=""
    width="56"
    height="56"
    loading="lazy"
    decoding="async"
    draggable="false"
    {@attach onFail}
  />
{:else}
  <svg
    class="{cls} op-id t{id.tone}"
    viewBox="0 0 5 5"
    shape-rendering="crispEdges"
    aria-hidden="true"
    data-seed={pubkey}
  >
    {#each id.cells as [x, y] (`${x}-${y}`)}<rect {x} {y} width="1" height="1" />{/each}
  </svg>
{/if}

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
