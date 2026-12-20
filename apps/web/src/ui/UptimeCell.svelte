<script lang="ts">
  // A table's uptime cell: the 30-day strip pinned to a fixed column and the percentage in a fixed-width,
  // right-aligned slot, so the bar sits at the same x on every row whatever the figure's width ("70.2%",
  // "100.0%") and the empty state ("—") keeps the same layout.
  import UptimeStrip from './UptimeStrip.svelte'
  let {
    pct,
    days,
    deferHits = false,
  }: { pct: number | null | undefined; days?: (number | null)[] | null; deferHits?: boolean } = $props()
</script>

<span class="uptime-cell" data-uptime-cell
  >{#if days?.length}<UptimeStrip {days} small {deferHits} />{:else}<span
      class="uptime-slot"
      aria-hidden="true"
    ></span>{/if}{#if pct != null}<span class="uptime-pct">{pct.toFixed(1)}%</span>{:else}<span
      class="uptime-pct faint"
      title="no monitor publishes history (nip-66 kind 1066) for this relay">—</span
    >{/if}</span
>
