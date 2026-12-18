<script lang="ts">
  import { numMode } from '../../prefs/modes.svelte.ts'
  // The software page (mockups js/pages/software.js): the .app-head (title, families and HHI note, the inline
  // share bar) and the families table.dt. Sort lives in the URL (the relays table's engine and URL state). A
  // share segment opens the relays table filtered to that family. Rendered at build time for no-JS (`ssr`) and
  // again on mount.
  import { onMount } from 'svelte'
  import { createEngine } from '../../table/engine.ts'
  import { decodeState, encodeState, type TableState } from '../../table/url-state.ts'
  import { softwareSpec, type SoftwareRow } from '../../table/others.ts'
  import { fmtN as fmtNum } from '../../domain/monitor-view.ts'
  // whole numbers in the visitor's digit grouping (preferences › numbers)
  const fmtN = (n: number | null | undefined) => fmtNum(n, numMode())
  import { SHARE_COLORS } from '../../table/relay-views.ts'
  import {
    shareParts,
    softwareHHI,
    softwareRelaysHref,
    spreadHeights,
    type SharePart,
  } from '../../domain/software-view.ts'
  import SectionGlyph from '../../ui/SectionGlyph.svelte'

  let {
    rows: given,
    total,
    ssr = false,
  }: {
    rows: SoftwareRow[]
    /** every relay in the snapshot (the share column's denominator, as the mockup's network total) */
    total: number
    /** the build-time render: marks the no-JS table so the mounted island can replace it */
    ssr?: boolean
  } = $props()

  // the mockup's order: most deployed first
  // svelte-ignore state_referenced_locally
  const rows = [...given].sort((a, b) => b.relays - a.relays)
  const spec = softwareSpec()
  const { fields, columns } = spec
  const colKeys = columns.map((c) => c.key)
  const engine = createEngine(rows, fields, spec.text)
  const hhi = softwareHHI(rows.map((r) => r.relays))
  // the inline share bar: the top seven families, then the rest as "other"
  const parts: SharePart[] = rows.slice(0, 7).map((r) => ({
    label: r.family,
    value: r.relays,
    href: softwareRelaysHref(r.family),
  }))
  parts.push({ label: 'other', value: rows.slice(7).reduce((a, r) => a + r.relays, 0) })
  const bar = shareParts(parts)
  // svelte-ignore state_referenced_locally
  const pct = (n: number) => `${total ? ((n / total) * 100).toFixed(1) : '0.0'}%`

  /** the table's columns: label, the field a header click sorts by (none: not sortable), right-aligned */
  const COLS: { label: string; sort?: string; num?: boolean }[] = [
    { label: 'family', sort: 'software' },
    { label: 'deployed', sort: 'relays', num: true },
    { label: 'share', num: true },
    { label: 'online', sort: 'online', num: true },
    { label: 'versions', sort: 'versions', num: true },
    { label: 'most deployed' },
    { label: 'spread' },
    { label: 'operators', sort: 'operators', num: true },
  ]

  let st: TableState = $state(decodeState(new URLSearchParams(), fields, colKeys))
  const shown = $derived(engine.run({ filter: st.filter, search: st.q, sort: st.sort }))
  /** with no sort in the URL the rows keep the mockup's order (deployed, most first) and no header is marked */
  const sortOf = $derived(st.sort ?? { key: 'relays', dir: 'desc' as const })

  function push(next: Partial<TableState>) {
    st = { ...st, ...next }
    const q = encodeState(st).toString()
    history.replaceState(history.state, '', `${location.pathname}${q ? `?${q}` : ''}`)
  }
  const sortBy = (key: string) =>
    push({
      sort: sortOf.key === key ? { key, dir: sortOf.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' },
    })

  function open(e: MouseEvent, tr: HTMLTableRowElement) {
    if ((e.target as Element).closest('input, a, button')) return
    tr.querySelector<HTMLAnchorElement>('a')?.click()
  }

  $effect(() => {
    const n = shown.length
    document.querySelectorAll('[data-shown-n]').forEach((el) => (el.textContent = fmtN(n)))
  })

  onMount(() => {
    st = decodeState(new URLSearchParams(location.search), fields, colKeys)
  })
</script>

<div class="app-head" data-static-table={ssr ? 'software' : undefined}>
  <div class="app-row">
    <h1 class="px-h1 app-title" data-reveal="0">software</h1>
    <span class="muted hide-sm">{rows.length} families · hhi {hhi}</span>
    <span class="spacer"></span>
    <div class="share-inline" title="share of observed relays · click a segment to filter the relays table">
      <div>
        <div class="share" role="group" aria-label="share of observed relays">
          {#each bar as p, i (p.label)}
            {#if p.href}
              <a
                href={p.href}
                title={`${p.label} · ${fmtN(p.value)}`}
                aria-label={`${p.text}: open the relays running ${p.label}`}
                style:width={`${p.pct}%`}
                style:background={SHARE_COLORS[i % SHARE_COLORS.length]}
              ></a>
            {:else}
              <span
                title={`${p.label} · ${fmtN(p.value)}`}
                style:width={`${p.pct}%`}
                style:background={SHARE_COLORS[i % SHARE_COLORS.length]}
              ></span>
            {/if}
          {/each}
        </div>
        <div class="share-legend">
          {#each bar as p, i (p.label)}
            <span><i style:background={SHARE_COLORS[i % SHARE_COLORS.length]}></i>{p.text}</span>
          {/each}
        </div>
      </div>
    </div>
  </div>
</div>

<div class="viewhost">
  <div
    class="table-wrap"
    data-reveal="2"
    data-testid="software-scroll"
    data-static-table={ssr ? 'software' : undefined}
  >
    <table class="dt sw-dt" aria-label="software families">
      <thead>
        <tr>
          {#each COLS as c (c.label)}
            {@const sorted = !!c.sort && !!st.sort && sortOf.key === c.sort}
            <th
              scope="col"
              class={[c.num && 'num', c.sort && 'sortable']}
              data-reveal="1"
              aria-sort={sorted ? (sortOf.dir === 'asc' ? 'ascending' : 'descending') : undefined}
              tabindex={c.sort ? 0 : undefined}
              onclick={c.sort ? () => sortBy(c.sort!) : undefined}
              onkeydown={c.sort ? (e) => e.key === 'Enter' && sortBy(c.sort!) : undefined}>{c.label}</th
            >
          {/each}
        </tr>
      </thead>
      <tbody>
        {#each shown as r (r.path)}
          <tr data-reveal="2" onclick={(e) => open(e, e.currentTarget)}>
            <td
              ><a href={r.path} class="row sw-link"><SectionGlyph section="software" mono />{r.family}</a></td
            >
            <td class="num">{fmtN(r.relays)}</td>
            <td class="num">{pct(r.relays)}</td>
            <td class="num">{r.relays ? `${Math.round((r.online / r.relays) * 100)}%` : '—'}</td>
            <td class="num">{r.versions}</td>
            <td class="muted ellipsis sw-top">{r.top ?? '—'}</td>
            <td
              ><span class="vspread" role="img" aria-label={`${r.versions} versions`}
                >{#each spreadHeights(r.spread) as h, i (i)}<i style:height={`${h}px`}></i>{/each}</span
              ></td
            >
            <td class="num">{r.operators}</td>
          </tr>
        {:else}
          <tr>
            <td colspan={COLS.length}>
              <div class="empty"><div>no software families in this snapshot.</div></div>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</div>
