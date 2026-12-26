<script lang="ts">
  // A header icon on the 7-pixel grid (pixel-icons.ts). PixelIcon.astro is the static twin.
  import { pixelIcon, type PixelIconName } from './pixel-icons.ts'
  let { name }: { name: PixelIconName } = $props()
  const icon = $derived(pixelIcon(name))
</script>

<svg
  viewBox={`0 0 7 ${icon.rows}`}
  class="px-icon"
  style:--px-rows={icon.rows}
  aria-hidden="true"
  fill="currentColor"
  shape-rendering="crispEdges"
  >{#each icon.cells as [x, y]}<rect {x} {y} width="1" height="1" style:--d={x + y} />{/each}</svg
>
