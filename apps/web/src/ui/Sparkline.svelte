<script lang="ts">
  // mockups js/charts.js › sparkline: a trace with a live end cell, stretched to the box (preserveAspectRatio none)
  import { sparkGeom } from './svg'
  let {
    values,
    width = 120,
    height = 26,
    label,
  }: { values: number[]; width?: number; height?: number; label?: string } = $props()
  const g = $derived(sparkGeom(values, width, height))
</script>

{#if g}
  <svg
    class="spark"
    viewBox={`0 0 ${width} ${height}`}
    preserveAspectRatio="none"
    role={label ? 'img' : undefined}
    aria-label={label}
    aria-hidden={label ? undefined : 'true'}
    ><path d={g.d} class="trace" data-reveal="chart" /><rect
      class="end"
      x={g.end[0] - 1.5}
      y={g.end[1] - 1.5}
      width="3"
      height="3"
    /></svg
  >
{:else}<span class="faint">—</span>{/if}
