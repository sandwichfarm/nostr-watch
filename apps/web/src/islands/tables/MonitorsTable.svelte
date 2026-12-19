<script lang="ts">
  // The monitors table (mockups js/pages/monitors.js › table.dt), presentational: MonitorsView decides the rows, their
  // order and what each one shows. The "use" checkbox is the first column, as the relays table's select column is.
  // Three row looks: in use, active but not in use, and inactive (no report within its own frequency × multiplier).
  import { localMonitor, summary } from '../../local/monitor.ts'
  const local = $derived(summary($localMonitor))
  import { timeMode } from '../../prefs/modes.svelte.ts'
  import { ago } from '../../domain/format.ts'
  import { freqLabel, monitorTitle, type MonitorState } from '../../domain/monitor-view.ts'
  import type { MonitorRow } from '../../table/others.ts'
  import SectionGlyph from '../../ui/SectionGlyph.svelte'
  import { staleTitle } from './monitors-model.ts'

  export type RowInfo = {
    state: MonitorState
    used: boolean
    /** used, active and not used, or inactive and not used */
    kind: 'used' | 'idle' | 'inactive'
    /** relays it reports; null unknown (`?`) */
    count: number | null
    /** the live count timed out on a relay: a lower bound */
    partial: boolean
    counting: boolean
    /** a live count got no answer */
    failed: boolean
    /** the count is of an inactive monitor's last reports, whatever their age: not current */
    stale: boolean
    /** the newest of those reports (unix s) */
    staleAt: number | null
    /** a monitor found after the page loaded (appended at the end) */
    fresh: boolean
    lastReport: number | null
  }

  let {
    rows,
    info,
    sort,
    now,
    fmtN,
    ssr = false,
    onSort,
    onUse,
    onCount,
    onInteract,
    onClear,
  }: {
    rows: MonitorRow[]
    info: (r: MonitorRow) => RowInfo
    sort: { key: string; dir: 'asc' | 'desc' } | null
    /** ms */
    now: number
    fmtN: (n: number | null | undefined) => string
    ssr?: boolean
    onSort: (key: string) => void
    onUse: (pubkey: string, on: boolean) => void
    onCount: (pubkey: string) => void
    /** the pointer or keyboard focus entered (true) or left (false) the table */
    onInteract: (on: boolean) => void
    onClear: () => void
  } = $props()

  /** the table's columns: label, the field a header click sorts by (none: not sortable), right-aligned */
  const COLS: { label: string; sort?: string; num?: boolean; title?: string }[] = [
    { label: 'use', title: 'the monitors whose reports this site reads for you' },
    { label: 'monitor', sort: 'monitor' },
    { label: 'state' },
    { label: 'reports every', sort: 'frequency', num: true },
    { label: 'last report', sort: 'report' },
    { label: 'networks', sort: 'networks' },
    { label: 'checks', sort: 'checks' },
    { label: 'relays', sort: 'seen', num: true },
  ]

  function open(e: MouseEvent, tr: HTMLTableRowElement) {
    if ((e.target as Element).closest('input, a, button')) return
    tr.querySelector<HTMLAnchorElement>('a')?.click()
  }
  let hover = false
  let focus = false
  const tell = () => onInteract(hover || focus)
</script>

<!-- the wrapper only listens (is the visitor using the table?); the controls inside carry the semantics -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="table-wrap"
  data-reveal="2"
  data-testid="monitors-scroll"
  data-static-table={ssr ? 'monitors' : undefined}
  onpointerenter={() => ((hover = true), tell())}
  onpointerleave={() => ((hover = false), tell())}
  onfocusin={() => ((focus = true), tell())}
  onfocusout={(e) => {
    if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) ((focus = false), tell())
  }}
>
  <table class="dt mon-dt" aria-label="monitors">
    <thead>
      <tr>
        {#each COLS as c (c.label)}
          {@const sorted = !!c.sort && sort?.key === c.sort}
          <th
            scope="col"
            class={[c.num && 'num', c.sort && 'sortable', c.label === 'use' && 'mon-use']}
            data-reveal="1"
            title={c.title}
            aria-sort={sorted ? (sort?.dir === 'asc' ? 'ascending' : 'descending') : undefined}
            tabindex={c.sort ? 0 : undefined}
            onclick={c.sort ? () => onSort(c.sort!) : undefined}
            onkeydown={c.sort ? (e) => e.key === 'Enter' && onSort(c.sort!) : undefined}
            >{c.label}{#if sorted}<span class="arr" aria-hidden="true">{sort?.dir === 'asc' ? '↑' : '↓'}</span
              >{/if}</th
          >
        {/each}
      </tr>
    </thead>
    <tbody>
      <tr class="mon-local" data-reveal="2" data-local-monitor onclick={(e) => open(e, e.currentTarget)}>
        <td class="mon-use"
          ><span role="img" title="always available" aria-label="always available">◆</span></td
        >
        <td
          ><a href="/monitors/local/" class="row"
            ><SectionGlyph section="monitors" /><span class="mon-name">local tests</span><span class="badge"
              >this browser</span
            ></a
          ></td
        >
        <td
          ><span class="badge" class:warn={!!$localMonitor.error}
            >{$localMonitor.error
              ? 'unavailable'
              : $localMonitor.stopped
                ? 'stopped'
                : $localMonitor.pending
                  ? 'checking'
                  : $localMonitor.fallback
                    ? 'in use'
                    : $localMonitor.mode === 'fallback'
                      ? 'standby'
                      : 'ready'}</span
          ></td
        >
        <td class="num"><a href="/monitors/local/">{$localMonitor.mode}</a></td>
        <td class="muted">{local.last ? ago(local.last, Date.now(), timeMode()) : '—'}</td>
        <td>clearnet</td>
        <td class="muted">open read count</td>
        <td class="num">{fmtN(local.checked)}</td>
      </tr>
      {#each rows as r (r.pubkey)}
        {@const s = info(r)}
        {@const title = monitorTitle(r)}
        <tr
          data-reveal="2"
          class={['mon-row', `mon-${s.kind}`]}
          data-pubkey={r.pubkey}
          data-kind={s.kind}
          data-new={s.fresh ? '' : undefined}
          onclick={(e) => open(e, e.currentTarget)}
        >
          <td class="mon-use"
            ><input
              type="checkbox"
              aria-label={`use ${title}`}
              checked={s.used}
              onchange={(e) => {
                onUse(r.pubkey, e.currentTarget.checked)
                e.currentTarget.checked = info(r).used
              }}
            /></td
          >
          <td
            >{#if r.path}<a href={r.path} class="row"
                ><SectionGlyph section="monitors" mono={s.kind === 'inactive'} /><span
                  class="ellipsis mon-name">{title}</span
                >{#if r.nostrwatch}<span class="badge">nostr.watch</span>{/if}</a
              >{:else}<span class="row"
                ><SectionGlyph section="monitors" mono /><span class="ellipsis mon-name">{title}</span></span
              >{/if}{#if s.fresh}<span class="badge mon-new" title="announced after this page was built"
                >new</span
              >{/if}</td
          >
          <td><span class="state {s.state.cls}">{s.state.label}</span></td>
          <td class="num">{freqLabel(r.frequency)}</td>
          <td class="muted">{s.lastReport ? ago(s.lastReport * 1000, now, timeMode()) : '—'}</td>
          <td>{r.networks.join(' ')}</td>
          <td class="muted ellipsis mon-checks">{r.checks.join(' ') || '—'}</td>
          <td class="num mon-count"
            >{#if s.counting}<span class="muted" aria-label="counting">…</span>{:else if s.count != null}<span
                class={s.stale ? 'muted mon-stale' : undefined}
                title={[
                  s.stale ? staleTitle(s.staleAt, Math.floor(now / 1000)) : '',
                  s.partial ? 'at least this many: a relay did not answer in time' : '',
                ]
                  .filter(Boolean)
                  .join('; ') || undefined}>{fmtN(s.count)}{s.partial ? '+' : ''}</span
              >{:else}<button
                class="btn ghost xs mon-q"
                title={s.failed
                  ? 'no relay answered in time: click to try again'
                  : s.state.key === 'on'
                    ? 'not counted yet: click to count the relays it reports now'
                    : 'not counted yet: click to count the relays in its last reports (not current)'}
                aria-label={`count the relays ${title} reports`}
                onclick={() => onCount(r.pubkey)}>?</button
              >{/if}</td
          >
        </tr>
      {:else}
        <tr>
          <td colspan={COLS.length}>
            <div class="empty">
              <div>no monitors match these filters.</div>
              <button class="btn" onclick={onClear}>clear filters</button>
            </div>
          </td>
        </tr>
      {/each}
    </tbody>
  </table>
</div>
