<script lang="ts">
  // The overview's parts that show time: the open tile's line, the uptime tile and the uptime panel. Rendered at build
  // time inside the page, and mounted over it (mount.ts › data-history-part) when only the live lookup has history.
  import Sparkline from '../../ui/Sparkline.svelte'
  import UptimeStrip from '../../ui/UptimeStrip.svelte'
  import { text } from '../../domain/format.ts'
  import { lineGeom } from '../../ui/svg.ts'
  import { fmtN, type HistoryView } from '../../layouts/relay-view.ts'

  let {
    part,
    history,
    note,
    monitors = 0,
  }: {
    part: 'open' | 'uptime' | 'panel'
    history: HistoryView
    /** who the history is from, or why there is none */
    note: string
    /** how many monitors measured open, for the tile without a line */
    monitors?: number
  } = $props()

  const up = $derived(history.uptime)
  const pts = $derived(history.open?.points ?? [])
  const chart = $derived(lineGeom(pts, 600, 72))
</script>

{#if part === 'open'}
  {#if history.open}<Sparkline
      values={pts}
      width={120}
      label={`open rtt over the last ${pts.length} checks`}
    />{:else}<span class="tile-note">{monitors} monitor{monitors === 1 ? '' : 's'}</span>{/if}
{:else if part === 'uptime'}
  <dl>
    <dt class="px-label">uptime 30d</dt>
    <dd>
      <span class="px-kpi" title={up == null ? note : undefined}>{up == null ? '—' : up.toFixed(1)}</span
      ><span class="unit">%</span>
    </dd>
  </dl>
  <UptimeStrip days={history.days} small />
{:else}
  <div class="panel-head">
    <h2 class="px-label">uptime</h2>
    <span class="end">
      <span class="seg-ctl xs" role="group" aria-label="window">
        {#each ['24h', '7d', '30d'] as w (w)}<button
            type="button"
            aria-pressed={w === '30d'}
            disabled
            title={up == null ? note : 'the last 30 days, one cell per day'}>{w}</button
          >{/each}
      </span>
    </span>
  </div>
  <UptimeStrip days={history.days} />
  <div class="row muted strip-axis">
    <span>30 days ago</span><span title={note}
      >{up == null
        ? note
        : `${up.toFixed(1)}% · ${history.outageDays} day${history.outageDays === 1 ? '' : 's'} with an outage`}</span
    ><span>today</span>
  </div>
  <div class="panel-sub">
    <span class="px-label">open rtt · {chart ? `last ${pts.length} checks` : 'last 24 h'}</span><span
      class="badge"
      title={note}>{chart ? `by ${text(history.open!.by, 40)}` : 'no history'}</span
    >
  </div>
  <svg
    class={chart ? 'chart' : 'chart blank'}
    viewBox="0 0 600 72"
    preserveAspectRatio="none"
    role="img"
    aria-label={chart
      ? `open rtt over the last ${pts.length} checks, ${fmtN(Math.min(...pts))} to ${fmtN(Math.max(...pts))} ms`
      : note}
  >
    {#each [0.25, 0.5, 0.75] as t (t)}<line class="grid" x1="0" x2="600" y1={t * 72} y2={t * 72} />{/each}
    {#if chart}<path class="area" d={chart.area} /><path
        class="line trace"
        d={chart.line}
        vector-effect="non-scaling-stroke"
      />{/if}
  </svg>
{/if}
