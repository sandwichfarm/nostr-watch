<script lang="ts">
  import Sparkline from './Sparkline.svelte'
  // One joined strip: single outer radius, 1px seams, no inner rounding (r2 #16).
  export type Vital = { label: string; value: string; unit?: string; spark?: number[]; note?: string }
  let { items }: { items: Vital[] } = $props()
</script>

<div class="vitals" role="list" data-reveal="vitals">
  {#each items as v (v.label)}
    <div class="tile" role="listitem">
      <span class="px-label">{v.label}</span>
      <span class="px-kpi num"
        >{v.value}{#if v.unit}<small class="muted"> {v.unit}</small>{/if}</span
      >
      {#if v.spark && v.spark.length}<Sparkline values={v.spark} />{:else if v.note}<span class="muted note"
          >{v.note}</span
        >{/if}
    </div>
  {/each}
</div>
