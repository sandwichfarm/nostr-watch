<script lang="ts">
  // Compact header lockup (brand.md amendment r3, mockups js/brand.js › headerLockup): the mark at 1 px per
  // unit (14 px, the nav icons' size) and the wordmark at the smallest crisp unit ≥ 4/3 px (shell.css sizes
  // it per device-pixel ratio), so its x-height meets the 13 px nav labels.
  import { WORDMARK, glyphRuns, markCells } from './glyphs.ts'
  let { href = '/' }: { href?: string } = $props()
  const cells = markCells()
  const word = glyphRuns(WORDMARK)
</script>

<a class="lockup" {href} aria-label="nostr.watch home">
  <svg
    viewBox="0 0 14 14"
    width="14"
    height="14"
    class="glyph glow mark"
    shape-rendering="crispEdges"
    aria-hidden="true"
  >
    {#each cells as c (c.i)}<rect
        x={c.x}
        y={c.y}
        width="4"
        height="4"
        class={c.cls}
        data-cell={c.i}
        data-home={c.cls}
      />{/each}
  </svg>
  <svg
    viewBox="0 0 {word.w} {word.h}"
    width={word.w * 2}
    height={word.h * 2}
    class="glyph wordmark glow"
    shape-rendering="crispEdges"
    aria-hidden="true"
  >
    <g class="lit"
      >{#each word.runs as r (`${r.x}.${r.y}`)}<rect
          x={r.x}
          y={r.y}
          width={r.w}
          height="1"
          class={r.cls}
        />{/each}</g
    >
  </svg>
</a>
