<script lang="ts">
  import { uptimeCell } from './svg'
  let { days, small = false }: { days: (number | null)[]; small?: boolean } = $props()
  const pct = $derived.by(() => {
    const v = days.filter((d): d is number => d != null)
    return v.length ? (v.reduce((a, b) => a + b, 0) / v.length) * 100 : null
  })
</script>

<span
  class="uptime"
  class:sm={small}
  role="img"
  aria-label={pct == null ? 'no uptime data' : `uptime ${pct.toFixed(1)}%`}
>
  {#each days as d, i (i)}<i class={uptimeCell(d)}></i>{/each}
</span>
