<script lang="ts">
  import { numMode, timeMode } from '../../prefs/modes.svelte.ts'
  // The monitors page (mockups js/pages/monitors.js): the .app-head (title, schedule statline, table/map switch;
  // the "auto" note, then filter), the monitors table.dt and the map view, which is the monitor-map napplet in
  // the mockup's .map panel. Filters, presets, sort and view live in the URL and local presets (the relays
  // table's engine, namespace `monitors`). Rendered at build time for no-JS (`ssr`) and again on mount.
  import { onMount } from 'svelte'
  import { createEngine } from '../../table/engine.ts'
  import { OPS, isGroup, type Group, type Rule } from '../../table/query.ts'
  import { decodeState, encodeState, type TableState } from '../../table/url-state.ts'
  import { createPresets } from '../../table/presets.ts'
  import { monitorsSpec, type MonitorRow } from '../../table/others.ts'
  import { ago } from '../../domain/format.ts'
  import { fmtN as fmtNum, freqLabel, monitorState, monitorTitle } from '../../domain/monitor-view.ts'
  import { liveAuthors, monitorFill, parseFill } from '../../sources/monitors.ts'
  // whole numbers in the visitor's digit grouping (preferences › numbers)
  const fmtN = (n: number | null | undefined) => fmtNum(n, numMode())
  import { prefs } from '../../prefs/index.ts'
  import SectionGlyph from '../../ui/SectionGlyph.svelte'
  import UiIcon from '../../ui/UiIcon.svelte'

  let {
    rows: given,
    at,
    ssr = false,
  }: {
    rows: MonitorRow[]
    /** the snapshot's time (unix seconds): schedule state is judged as of it, like the status bar */
    at: number
    /** the build-time render: marks the no-JS table so the mounted island can replace it */
    ssr?: boolean
  } = $props()

  // the mockup's order: most relays seen first
  // svelte-ignore state_referenced_locally
  const rows = [...given].sort((a, b) => b.relaysSeen - a.relaysSeen)
  // svelte-ignore state_referenced_locally
  const spec = monitorsSpec(() => at)
  const { fields, columns } = spec
  const colKeys = columns.map((c) => c.key)
  const engine = createEngine(rows, fields, spec.text)
  const presets = createPresets(typeof localStorage === 'undefined' ? null : localStorage, fields, colKeys, {
    ns: 'monitors',
    filters: spec.filters,
    columns: spec.columnSets,
  })
  const fieldKeys = Object.keys(fields)
  const states = rows.map((r) => [r.pubkey, monitorState(r, at)] as const)
  const stateOf = new Map(states)
  const count = (k: string) => states.filter(([, s]) => s.key === k).length
  const reporting = rows.filter((r) => r.relaysSeen > 0).length
  const located = rows.filter((r) => r.located)

  /** the table's columns: label, the field a header click sorts by (none: not sortable), right-aligned */
  const COLS: { label: string; sort?: string; num?: boolean }[] = [
    { label: 'monitor', sort: 'monitor' },
    { label: 'state' },
    { label: 'freq', sort: 'frequency', num: true },
    { label: 'last report', sort: 'report' },
    { label: 'networks', sort: 'networks' },
    { label: 'checks', sort: 'checks' },
    { label: 'relays', sort: 'seen', num: true },
    { label: 'use' },
  ]

  let st: TableState = $state(decodeState(new URLSearchParams(), fields, colKeys))
  let pop = $state(false)
  let popAt = $state({ top: 0, left: 0 })
  let presetName = $state('')
  let presetList = $state(presets.filters())
  // svelte-ignore state_referenced_locally
  let now = $state(at * 1000)
  let selected: string[] = $state([])
  const custom = $derived(selected.length > 0)
  const shown = $derived(engine.run({ filter: st.filter, search: st.q, sort: st.sort }))
  const nRules = $derived(st.filter.items.length)

  function push(next: Partial<TableState>) {
    st = { ...st, ...next }
    const q = encodeState(st).toString()
    history.replaceState(history.state, '', `${location.pathname}${q ? `?${q}` : ''}`)
  }
  const sortBy = (key: string) =>
    push({
      sort: st.sort?.key === key ? { key, dir: st.sort.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' },
    })
  const applyPreset = (pid: string) => {
    const p = presets.filters().find((x) => x.id === pid)
    if (p) push({ filter: structuredClone($state.snapshot(p.filter) as Group), preset: p.id })
  }
  const setFilter = (filter: Group) => push({ filter, preset: null })
  const firstOp = (f: string) => OPS[fields[f]!.type][0]!
  const blank = (f: string): Rule['v'] => (fields[f]!.type === 'bool' ? true : '')
  const addRule = () =>
    setFilter({
      mode: st.filter.mode,
      items: [...st.filter.items, { f: 'monitor', op: firstOp('monitor'), v: '' }],
    })
  const updateRule = (i: number, patch: Partial<Rule>) =>
    setFilter({
      ...st.filter,
      items: st.filter.items.map((it, j) => (j === i && !isGroup(it) ? { ...it, ...patch } : it)),
    })
  const removeRule = (i: number) =>
    setFilter({ ...st.filter, items: st.filter.items.filter((_, j) => j !== i) })
  function valueOf(f: string, raw: string): Rule['v'] {
    const t = fields[f]!.type
    if (t === 'num') return Number(raw)
    if (t === 'bool') return raw === 'true'
    return raw.slice(0, 64)
  }
  function savePreset() {
    const p = presets.saveFilter(presetName, $state.snapshot(st.filter) as Group)
    presetList = presets.filters()
    presetName = ''
    push({ preset: p.id })
  }
  /** Open the filter builder under its button (js/table.js › placeUnder). */
  function openPop(e: MouseEvent) {
    if (pop) return void (pop = false)
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    popAt = {
      top: Math.round(r.bottom + 6),
      left: Math.round(Math.max(8, Math.min(r.left, innerWidth - 648))),
    }
    pop = true
  }
  const setView = (view: 'table' | 'map') => push({ view })

  /** The monitors NIP-66 queries use (preference `monitors.selected`); empty means the build's defaults. */
  function choose(pubkey: string, on: boolean) {
    const base = custom ? selected : [...auto]
    const next = on ? [...new Set([...base, pubkey])] : base.filter((p) => p !== pubkey)
    // an empty custom set would read as "auto": keep the choice explicit by never saving it empty
    selected = next.length ? next : selected
    prefs().set('monitors.selected', $state.snapshot(selected))
  }
  function backToAuto() {
    selected = []
    prefs().set('monitors.selected', [])
  }
  /** automatic selection (sources/monitors.ts › liveAuthors): the nostr.watch defaults, topped up with the best other
   *  active monitors while fewer than `monitors.minActive` defaults were active at the snapshot */
  let minActive = $state(3)
  const auto = $derived.by(() => {
    const defaults = rows.filter((r) => r.nostrwatch).map((r) => r.pubkey)
    return new Set(liveAuthors([], defaults, parseFill(monitorFill(rows, defaults, at)), minActive))
  })
  const checked = (r: MonitorRow) => (custom ? selected.includes(r.pubkey) : auto.has(r.pubkey))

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
    if (st.view !== 'map') st.view = 'table'
    now = Date.now()
    const store = prefs()
    const read = () => {
      minActive = store.get('monitors.minActive') as number
      const v = store.get('monitors.selected')
      selected = Array.isArray(v) ? v.filter((p) => rows.some((r) => r.pubkey === p)) : []
    }
    read()
    const off = store.subscribe(
      (_, changed) =>
        (changed.includes('monitors.selected') || changed.includes('monitors.minActive')) && read(),
    )
    document
      .querySelectorAll<HTMLElement>('[data-static-table="monitors"]')
      .forEach((el) => (el.hidden = true))
    const close = (e: KeyboardEvent) => e.key === 'Escape' && (pop = false)
    addEventListener('keydown', close)
    return () => {
      off()
      removeEventListener('keydown', close)
    }
  })
</script>

<div class="app-head" data-static-table={ssr ? 'monitors' : undefined}>
  <div class="app-row">
    <h1 class="px-h1 app-title" data-reveal="0">monitors</h1>
    <div class="statline">
      <span class="stat" data-reveal="1"
        ><b class="num ok-text">{fmtN(count('on'))}</b> <span class="muted">on schedule</span></span
      >
      <span class="stat" data-reveal="1"
        ><b class="num warn-text">{fmtN(count('behind'))}</b> <span class="muted">behind</span></span
      >
      <span class="stat" data-reveal="1"
        ><b class="num bad-text">{fmtN(count('overdue'))}</b> <span class="muted">overdue</span></span
      >
      <span class="stat" data-reveal="1"
        ><b class="num">{fmtN(reporting)}</b> <span class="muted">reporting</span></span
      >
    </div>
    <span class="spacer"></span>
    <div class="seg-ctl" role="group" aria-label="view">
      <button aria-pressed={st.view !== 'map'} onclick={() => setView('table')}>table</button>
      <button aria-pressed={st.view === 'map'} onclick={() => setView('map')}>map</button>
    </div>
  </div>
  <div class="app-row">
    {#if custom}
      <span
        class="muted ellipsis mode-note"
        title="your choice is saved in preferences. clear it to fall back to the build defaults."
        >custom selection · {selected.length} monitors<button class="btn ghost xs" onclick={backToAuto}
          >back to auto</button
        ></span
      >
    {:else}
      <span
        class="muted ellipsis mode-note"
        title="nostr.watch monitors are used by default (set by build parameters). if they go quiet, the site degrades to other monitors covering the same relays. tick any monitor to choose your own set."
        >auto: the build’s default monitors · tick any to choose your own</span
      >
    {/if}
    <span class="spacer"></span>
    {#if st.view !== 'map'}
      <button
        class={['btn ghost xs mon-filter', nRules && 'on']}
        aria-expanded={pop}
        aria-haspopup="dialog"
        onclick={openPop}>filter{nRules ? ` · ${nRules}` : ''}</button
      >
    {/if}
  </div>
</div>

{#if pop && st.view !== 'map'}
  <div
    class="popover drop fb-pop"
    role="dialog"
    aria-label="filter builder"
    style:top={`${popAt.top}px`}
    style:left={`${popAt.left}px`}
  >
    <div class="pop-head">
      <h3 class="px-label">filter</h3>
      <span class="spacer"></span><span class="muted">{fmtN(shown.length)} match</span>
    </div>
    <div class="chips mon-presets" role="group" aria-label="presets">
      {#each presetList.filter((p) => p.pinned) as p (p.id)}
        <button class="chip" aria-pressed={st.preset === p.id} onclick={() => applyPreset(p.id)}
          >{p.name}</button
        >
      {/each}
    </div>
    <div class="fb-group">
      <div class="fb-mode">
        <span class="muted">match</span>
        <div class="seg-ctl xs" role="group" aria-label="match">
          <button
            aria-pressed={st.filter.mode === 'and'}
            onclick={() => setFilter({ ...st.filter, mode: 'and' })}>all</button
          >
          <button
            aria-pressed={st.filter.mode === 'or'}
            onclick={() => setFilter({ ...st.filter, mode: 'or' })}>any</button
          >
        </div>
        <span class="muted">of these</span>
      </div>
      {#each st.filter.items as it, i (i)}
        {#if isGroup(it)}
          <div class="fb-group nested">
            <div class="fb-mode">
              <span class="muted">group: {it.items.length} rules</span>
              <button class="iconbtn xs" aria-label="remove group" onclick={() => removeRule(i)}
                ><UiIcon name="x" /></button
              >
            </div>
          </div>
        {:else}
          <div class="fb-rule">
            <select
              class="in xs"
              aria-label="field"
              value={it.f}
              onchange={(e) => {
                const f = e.currentTarget.value
                updateRule(i, { f, op: firstOp(f), v: blank(f) })
              }}
            >
              {#each fieldKeys as k (k)}<option value={k}>{fields[k]!.label}</option>{/each}
            </select>
            <select
              class="in xs"
              aria-label="operator"
              value={it.op}
              onchange={(e) => updateRule(i, { op: e.currentTarget.value })}
            >
              {#each OPS[fields[it.f]!.type] as op (op)}<option value={op}>{op}</option>{/each}
            </select>
            {#if fields[it.f]!.type === 'bool'}
              <div class="seg-ctl xs" role="group" aria-label="value">
                <button aria-pressed={it.v === true} onclick={() => updateRule(i, { v: true })}>yes</button>
                <button aria-pressed={it.v === false} onclick={() => updateRule(i, { v: false })}>no</button>
              </div>
            {:else}
              <input
                class="in xs"
                aria-label="value"
                maxlength="64"
                placeholder={fields[it.f]!.type === 'date'
                  ? '6h, 2d'
                  : fields[it.f]!.type === 'num'
                    ? 'number'
                    : 'text'}
                value={String(it.v ?? '')}
                oninput={(e) => updateRule(i, { v: valueOf(it.f, e.currentTarget.value) })}
              />
            {/if}
            <button class="iconbtn xs" aria-label="remove rule" onclick={() => removeRule(i)}
              ><UiIcon name="x" /></button
            >
          </div>
        {/if}
      {/each}
      <div class="fb-add">
        <button class="btn ghost xs" onclick={addRule}><UiIcon name="plus" />rule</button>
      </div>
    </div>
    <div class="pop-foot">
      <input
        class="in xs"
        placeholder="preset name"
        aria-label="preset name"
        maxlength="40"
        bind:value={presetName}
      />
      <button class="btn primary xs" onclick={savePreset} disabled={!presetName.trim()}>save as preset</button
      >
      <span class="spacer"></span>
      <button class="btn ghost xs" onclick={() => setFilter({ ...st.filter, items: [] })}>clear</button>
      <button class="btn xs" onclick={() => (pop = false)}>done</button>
    </div>
  </div>
{/if}

<div class="viewhost" data-view={st.view === 'map' ? 'map' : 'table'}>
  {#if st.view === 'map'}
    <div class="scrollpane pad">
      <!-- the mockup's .map panel, drawn in the page (islands/map, a lazy chunk): zoom, groups by zoom level,
           tooltips on hover and focus, a ring on the active monitors -->
      <div class="map" data-map-panel data-reveal="chart">
        {#await import('../map/MonitorMap.svelte') then { default: MonitorMap }}
          <MonitorMap rows={located} {at} used={new Set(rows.filter(checked).map((r) => r.pubkey))} />
        {/await}
        <div class="legend">
          <span class="state online">on schedule</span>
          <span class="state stale">behind</span>
          <span class="state offline">overdue</span>
          <span class="live-text">□ active</span>
        </div>
      </div>
      <p class="muted note">{located.length} of {rows.length} monitors publish a geohash</p>
    </div>
  {:else}
    <div
      class="table-wrap"
      data-reveal="2"
      data-testid="monitors-scroll"
      data-static-table={ssr ? 'monitors' : undefined}
    >
      <table class="dt mon-dt" aria-label="monitors">
        <thead>
          <tr>
            {#each COLS as c (c.label)}
              {@const sorted = !!c.sort && st.sort?.key === c.sort}
              <th
                scope="col"
                class={[c.num && 'num', c.sort && 'sortable']}
                data-reveal="1"
                aria-sort={sorted ? (st.sort?.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                tabindex={c.sort ? 0 : undefined}
                onclick={c.sort ? () => sortBy(c.sort!) : undefined}
                onkeydown={c.sort ? (e) => e.key === 'Enter' && sortBy(c.sort!) : undefined}
                >{c.label}{#if sorted}<span class="arr" aria-hidden="true"
                    >{st.sort?.dir === 'asc' ? '↑' : '↓'}</span
                  >{/if}</th
              >
            {/each}
          </tr>
        </thead>
        <tbody>
          {#each shown as r (r.pubkey)}
            {@const s = stateOf.get(r.pubkey)!}
            <tr data-reveal="2" onclick={(e) => open(e, e.currentTarget)}>
              <td
                ><a href={r.path} class="row"
                  ><SectionGlyph section="monitors" mono={!r.nostrwatch} /><span class="ellipsis mon-name"
                    >{monitorTitle(r)}</span
                  >{#if r.nostrwatch}<span class="badge">nostr.watch</span>{/if}</a
                ></td
              >
              <td><span class="state {s.cls}">{s.label}</span></td>
              <td class="num">{freqLabel(r.frequency)}</td>
              <td class="muted">{r.lastReport ? ago(r.lastReport * 1000, now, timeMode()) : '—'}</td>
              <td>{r.networks.join(' ')}</td>
              <td class="muted ellipsis mon-checks">{r.checks.join(' ') || '—'}</td>
              <td class="num">{fmtN(r.relaysSeen)}</td>
              <td
                >{#if r.nostrwatch && !custom}<span
                    class="badge live"
                    title="build default (auto) · never saved">auto</span
                  >{:else}<input
                    type="checkbox"
                    aria-label={`use ${monitorTitle(r)}`}
                    checked={checked(r)}
                    onchange={(e) => {
                      choose(r.pubkey, e.currentTarget.checked)
                      e.currentTarget.checked = checked(r)
                    }}
                  />{/if}</td
              >
            </tr>
          {:else}
            <tr>
              <td colspan={COLS.length}>
                <div class="empty">
                  <div>no monitors match these filters.</div>
                  <button class="btn" onclick={() => applyPreset('all')}>clear filters</button>
                </div>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
</div>
