<script lang="ts">
  // Compact header lockup (brand.md amendment r3): mark at nav-icon size (14px), wordmark matched to nav labels.
  let { href = '/', compact = false }: { href?: string; compact?: boolean } = $props()
  const lit: [number, number, string][] = [
    [0, 0, 'lit'],
    [2, 0, 'lit'],
    [0, 1, 'lit'],
    [1, 1, 'lit'],
    [2, 1, 'live'],
    [0, 2, 'lit'],
    [1, 2, 'lit'],
  ]
  const off: [number, number][] = [
    [1, 0],
    [2, 2],
  ]
</script>

<a class="lockup" {href} aria-label="nostr.watch home">
  <svg
    class="mark"
    width="14"
    height="14"
    viewBox="0 0 13 13"
    shape-rendering="crispEdges"
    aria-hidden="true"
  >
    {#each off as [x, y] (`o${x}${y}`)}<rect
        x={x * 5}
        y={y * 5}
        width="3"
        height="3"
        fill="var(--mark-off)"
      />{/each}
    {#each lit as [x, y, k] (`l${x}${y}`)}<rect
        x={x * 5}
        y={y * 5}
        width="3"
        height="3"
        fill={k === 'live' ? 'var(--mark-live)' : 'var(--mark-lit)'}
      />{/each}
  </svg>
  {#if !compact}<span class="wordmark">nostr.watch</span>{/if}
</a>

<style>
  .lockup {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    text-decoration: none;
    color: var(--mark-word, var(--fg));
    line-height: 1;
  }
  .wordmark {
    font-family: var(--font-wordmark);
    font-size: 14px;
    letter-spacing: 0;
  }
</style>
