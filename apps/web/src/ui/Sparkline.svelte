<script lang="ts">
  import { sparkPath } from './svg'
  let {
    values,
    width = 120,
    height = 26,
    label,
  }: { values: number[]; width?: number; height?: number; label?: string } = $props()
  const d = $derived(sparkPath(values, width, height))
</script>

<svg
  class="spark"
  viewBox={`0 0 ${width} ${height}`}
  preserveAspectRatio="none"
  role={label ? 'img' : undefined}
  aria-label={label}
  aria-hidden={label ? undefined : 'true'}
>
  {#if d}<path {d} data-reveal="chart" />{/if}
</svg>
