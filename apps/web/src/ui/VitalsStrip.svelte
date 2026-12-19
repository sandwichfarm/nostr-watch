<script lang="ts">
  import Sparkline from './Sparkline.svelte'
  // One joined strip: single outer radius, 1px seams, no inner rounding (r2 #16). Markup as mockups home.js › tile:
  // dl (dt label, dd value + unit/delta), then the micro-viz (or an empty .spark that collapses).
  export type Vital = {
    label: string
    value: string
    unit?: string
    spark?: number[]
    /** no series to draw (the snapshot keeps no history): keep the spark's place with a faint "—", titled */
    noSpark?: string
    note?: string
    delta?: { text: string; tone?: 'ok' | 'bad' | 'muted'; title?: string }
    live?: boolean
  }
  let { items }: { items: Vital[] } = $props()
</script>

<!-- mockups js/pages/home.js › tile: each tile and its label join the enter chain -->
<div class="vitals" role="list">
  {#each items as v (v.label)}
    <div class="tile" class:live-edge={v.live} role="listitem" data-reveal="2">
      <dl>
        <dt class="px-label" data-reveal="1">{v.label}</dt>
        <dd>
          <span class="px-kpi kpi-val">{v.value}</span>{#if v.unit}<span class="unit">{v.unit}</span
            >{/if}{#if v.delta}<span
              class="delta {v.delta.tone === 'ok'
                ? 'ok-text'
                : v.delta.tone === 'bad'
                  ? 'bad-text'
                  : 'muted'}"
              title={v.delta.title}>{v.delta.text}</span
            >{/if}{#if v.note}<span class="unit">{v.note}</span>{/if}
        </dd>
      </dl>
      {#if v.spark && v.spark.length}<Sparkline values={v.spark} width={160} />{:else if v.noSpark}<div
          class="spark none"
          title={v.noSpark}
        >
          <span class="faint">—</span>
        </div>{:else}<div class="spark"></div>{/if}
    </div>
  {/each}
</div>
