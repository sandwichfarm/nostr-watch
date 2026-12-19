<script lang="ts">
  import { hueFromString } from './colors'
  // 5x5 mirrored pixel identicon in the relay's deterministic hue.
  let { seed, hue: hueProp, size = 14 }: { seed: string; hue?: number; size?: number } = $props()
  const hue = $derived(hueProp ?? hueFromString(seed))
  const cells = $derived.by(() => {
    let h = 0
    for (let i = 0; i < seed.length; i++) h = (Math.imul(h, 31) + seed.charCodeAt(i)) | 0
    const out: [number, number][] = []
    for (let y = 0; y < 5; y++)
      for (let x = 0; x < 3; x++)
        if ((h >>> (y * 3 + x)) & 1) {
          out.push([x, y])
          if (x < 2) out.push([4 - x, y])
        }
    return out
  })
</script>

<svg
  class="ident"
  width={size}
  height={size}
  viewBox="0 0 5 5"
  shape-rendering="crispEdges"
  aria-hidden="true"
  style:color={`hsl(${hue} 62% 62%)`}
>
  {#each cells as [x, y] (`${x}-${y}`)}<rect {x} {y} width="1" height="1" fill="currentColor" />{/each}
</svg>
