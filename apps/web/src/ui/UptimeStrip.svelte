<script lang="ts">
  // The 30-day uptime bar: one continuous bar, no per-day gaps. Consecutive days of the same status merge into a
  // run, so the colour changes only where the status does; days without data are a muted tone, not a hole. Each
  // day stays inspectable: a transparent per-day hit area inside its run carries the tooltip (and, on the full
  // size strip, keyboard focus).
  import { uptimeCell, uptimeRuns } from './svg'
  let {
    days,
    small = false,
    deferHits = false,
  }: { days: (number | null)[]; small?: boolean; deferHits?: boolean } = $props()
  let inspecting = $state(false)
  const pct = $derived.by(() => {
    const v = days.filter((d): d is number => d != null)
    return v.length ? (v.reduce((a, b) => a + b, 0) / v.length) * 100 : null
  })
  const runs = $derived(uptimeRuns(days))
  const label = $derived(pct == null ? 'no uptime data' : `uptime ${pct.toFixed(1)}%`)
  /** day i of n, oldest first: "today", "yesterday", "12 days ago" */
  const when = (i: number) => {
    const ago = days.length - 1 - i
    return ago === 0 ? 'today' : ago === 1 ? 'yesterday' : `${ago} days ago`
  }
  const tip = (i: number) => {
    const d = days[i]
    return `${when(i)}: ${d == null ? 'no data' : `${(d * 100).toFixed(1)}% up`}`
  }
</script>

{#if small}
  <!-- A virtualized table needs the coloured runs immediately. Its transparent
       day targets are only needed while a pointer is inside this particular strip. -->
  <span
    class="uptime sm"
    role="img"
    aria-label={label}
    data-runs={runs.length}
    onpointerenter={() => (inspecting = true)}
    onpointerleave={() => (inspecting = false)}
  >
    {#each runs as run (run.start)}<span class="run {run.status}" style:flex-grow={run.days.length}
        >{#if !deferHits || inspecting}{#each run.days as i (i)}<i class={uptimeCell(days[i])} title={tip(i)}
            ></i>{/each}{/if}</span
      >{/each}
  </span>
{:else}
  <span class="uptime" role="list" aria-label={label} data-runs={runs.length}>
    {#each runs as run (run.start)}<span
        class="run {run.status}"
        role="presentation"
        style:flex-grow={run.days.length}
        >{#each run.days as i (i)}<i
            class={uptimeCell(days[i])}
            role="listitem"
            tabindex="0"
            title={tip(i)}
            aria-label={tip(i)}
          ></i>{/each}</span
      >{/each}
  </span>
{/if}
