<script lang="ts">
  // A section icon for islands (mockups js/brand.js › sectionIcon): the same rects as Glyph.astro, from the
  // approved grids, with no innerHTML.
  import { glyphRuns, sectionGrid, type Section } from './glyphs.ts'
  let { section, scale = 1, mono = false }: { section: Section; scale?: number; mono?: boolean } = $props()
  const g = $derived(glyphRuns(sectionGrid(section)))
</script>

<svg
  viewBox={`0 0 ${g.w} ${g.h}`}
  width={g.w * scale}
  height={g.h * scale}
  class={['glyph', mono && 'mono', `sec-${section}`]}
  shape-rendering="crispEdges"
  aria-hidden="true"
  >{#each g.runs.filter((r) => !r.lit) as r, i (i)}<rect
      x={r.x}
      y={r.y}
      width={r.w}
      height="1"
      class={r.cls}
    />{/each}<g class="lit"
    >{#each g.runs.filter((r) => r.lit) as r, i (i)}<rect
        x={r.x}
        y={r.y}
        width={r.w}
        height="1"
        class={r.cls}
      />{/each}</g
  ></svg
>
