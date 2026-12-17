<script lang="ts" generics="R">
  // Monitors / operators / software island (M6.8): the relays table engine, URL state and presets over a
  // per-table spec. Fixed viewport with internal scroll; the static table stays for no-JS and is hidden here.
  import { onMount } from 'svelte'
  import { createEngine } from '../../table/engine.ts'
  import { OPS, countRules, describeRule, isGroup, type Group, type Rule } from '../../table/query.ts'
  import { decodeState, encodeState, type TableState } from '../../table/url-state.ts'
  import { createPresets } from '../../table/presets.ts'
  import type { TableSpec } from '../../table/others.ts'

  let { spec, rows }: { spec: TableSpec<R>; rows: R[] } = $props()

  // svelte-ignore state_referenced_locally
  const { fields, columns, defaultCols, id } = spec
  const colKeys = columns.map((c) => c.key)
  // svelte-ignore state_referenced_locally
  const engine = createEngine(rows, fields, spec.text)
  const store = typeof localStorage === 'undefined' ? null : localStorage
  // svelte-ignore state_referenced_locally
  const presets = createPresets(store, fields, colKeys, {
    ns: id,
    filters: spec.filters,
    columns: spec.columnSets,
  })
  const fieldKeys = Object.keys(fields)

  let st: TableState = $state(decodeState(new URLSearchParams(), fields, colKeys))
  let pop: 'filter' | 'cols' | null = $state(null)
  let draft: Rule = $state({ f: fieldKeys[0]!, op: OPS[fields[fieldKeys[0]!]!.type][0]!, v: '' })
  let presetName = $state('')
  let presetList = $state(presets.filters())
  let colSets = $state(presets.columnSets())

  const cols = $derived(
    (st.cols ?? defaultCols).map((k) => columns.find((c) => c.key === k)!).filter(Boolean),
  )
  const shown = $derived(engine.run({ filter: st.filter, search: st.q, sort: st.sort }))
  const grid = $derived(cols.map((c) => `${c.width}px`).join(' '))

  function push(next: Partial<TableState>) {
    st = { ...st, ...next }
    const q = encodeState(st).toString()
    history.replaceState(history.state, '', `${location.pathname}${q ? `?${q}` : ''}`)
  }
  const sortBy = (key: string) =>
    push({
      sort: st.sort?.key === key ? { key, dir: st.sort.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' },
    })
  const ariaSort = (key: string) =>
    st.sort?.key === key ? (st.sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'
  function applyPreset(pid: string) {
    const p = presets.filters().find((x) => x.id === pid)
    if (p) push({ filter: structuredClone(p.filter), preset: p.id })
  }
  function setField(f: string) {
    draft = { f, op: OPS[fields[f]!.type][0]!, v: fields[f]!.type === 'bool' ? true : '' }
  }
  function draftValue(): unknown {
    const t = fields[draft.f]!.type
    const raw = String(draft.v ?? '')
    if (t === 'num') return draft.op === 'between' ? raw.split(/[ ,]+/).map(Number) : Number(raw)
    if (t === 'enum')
      return raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    if (t === 'nips') return raw.split(/[ ,]+/).map(Number).filter(Number.isInteger)
    if (t === 'bool') return draft.v === true || raw === 'true'
    return raw.slice(0, 128)
  }
  function addRule() {
    const filter: Group = { mode: st.filter.mode, items: [...st.filter.items, { ...draft, v: draftValue() }] }
    push({ filter, preset: null })
  }
  const removeRule = (i: number) =>
    push({ filter: { ...st.filter, items: st.filter.items.filter((_, j) => j !== i) }, preset: null })
  const toggleMode = () => push({ filter: { ...st.filter, mode: st.filter.mode === 'and' ? 'or' : 'and' } })
  function savePreset() {
    const p = presets.saveFilter(presetName, $state.snapshot(st.filter) as Group)
    presetList = presets.filters()
    presetName = ''
    push({ preset: p.id })
  }
  function saveCols() {
    presets.saveColumns(presetName, st.cols ?? defaultCols)
    colSets = presets.columnSets()
    presetName = ''
  }
  function toggleCol(k: string) {
    const cur = st.cols ?? defaultCols
    const next = cur.includes(k) ? cur.filter((c) => c !== k) : [...cur, k]
    if (next.length) push({ cols: next })
  }

  onMount(() => {
    st = decodeState(new URLSearchParams(location.search), fields, colKeys)
    document.querySelectorAll<HTMLElement>(`[data-static-table="${id}"]`).forEach((el) => (el.hidden = true))
  })
</script>

<div class="table-island" data-table-island={id}>
  <div class="toolbar" data-reveal="toolbar">
    <input
      class="search"
      type="search"
      placeholder={`search ${spec.label}`}
      aria-label={`search ${spec.label}`}
      value={st.q}
      oninput={(e) => push({ q: e.currentTarget.value.slice(0, 128) })}
    />
    <div class="presets" role="group" aria-label="presets">
      {#each presetList.filter((p) => p.pinned) as p (p.id)}
        <button class="chip" class:on={st.preset === p.id} onclick={() => applyPreset(p.id)}>{p.name}</button>
      {/each}
    </div>
    <button
      class="tool"
      onclick={() => (pop = pop === 'filter' ? null : 'filter')}
      aria-expanded={pop === 'filter'}
    >
      filter{countRules(st.filter) ? ` · ${countRules(st.filter)}` : ''}
    </button>
    <button class="tool" onclick={() => (pop = pop === 'cols' ? null : 'cols')} aria-expanded={pop === 'cols'}
      >columns</button
    >
    <span class="count" aria-live="polite">{shown.length} shown of {rows.length}</span>
  </div>

  {#if st.filter.items.length}
    <div class="chips" aria-label="active filters">
      <button class="mode" onclick={toggleMode} title="match all / any">{st.filter.mode}</button>
      {#each st.filter.items as it, i}
        <span class="chip rule">
          {isGroup(it) ? `group (${countRules(it)})` : describeRule(it, fields[it.f]?.label)}
          <button aria-label="remove filter" onclick={() => removeRule(i)}>×</button>
        </span>
      {/each}
    </div>
  {/if}

  {#if pop === 'filter'}
    <div class="pop" role="dialog" aria-label="filter builder">
      <select aria-label="field" value={draft.f} onchange={(e) => setField(e.currentTarget.value)}>
        {#each fieldKeys as k}<option value={k}>{fields[k]!.label}</option>{/each}
      </select>
      <select aria-label="operator" bind:value={draft.op}>
        {#each OPS[fields[draft.f]!.type] as op}<option value={op}>{op}</option>{/each}
      </select>
      {#if fields[draft.f]!.type === 'bool'}
        <select aria-label="value" bind:value={draft.v}>
          <option value={true}>yes</option><option value={false}>no</option>
        </select>
      {:else}
        <input
          aria-label="value"
          bind:value={draft.v}
          maxlength="128"
          list={fields[draft.f]!.options ? `opts-${id}` : undefined}
        />
        {#if fields[draft.f]!.options}
          <datalist id={`opts-${id}`}>
            {#each fields[draft.f]!.options!(rows) as o}<option value={o}></option>{/each}
          </datalist>
        {/if}
      {/if}
      <button class="tool" onclick={addRule}>add rule</button>
      <span class="sep"></span>
      <input placeholder="preset name" aria-label="preset name" bind:value={presetName} maxlength="48" />
      <button class="tool" onclick={savePreset} disabled={!presetName.trim()}>save as preset</button>
    </div>
  {:else if pop === 'cols'}
    <div class="pop" role="dialog" aria-label="columns">
      {#each columns as c}
        <label class="prow-item"
          ><input
            type="checkbox"
            checked={(st.cols ?? defaultCols).includes(c.key)}
            onchange={() => toggleCol(c.key)}
          />
          {c.label}</label
        >
      {/each}
      <div class="prow">
        {#each colSets as s (s.id)}<button class="chip" onclick={() => push({ cols: [...s.cols] })}
            >{s.name}</button
          >{/each}
      </div>
      <div class="prow">
        <input
          placeholder="column set name"
          aria-label="column set name"
          bind:value={presetName}
          maxlength="48"
        />
        <button class="tool" onclick={saveCols} disabled={!presetName.trim()}>save columns</button>
        <button class="tool" onclick={() => push({ cols: null })}>reset</button>
      </div>
    </div>
  {/if}

  <div class="tscroll" data-testid={`${id}-scroll`}>
    <div class="ttable" role="table" aria-label={spec.label} aria-rowcount={shown.length}>
      <div class="trow thead" role="row" style:grid-template-columns={grid}>
        {#each cols as c (c.key)}
          <div role="columnheader" aria-sort={ariaSort(c.key)} class:num={c.num}>
            <button class="sort" onclick={() => sortBy(c.key)}>{c.label}</button>
          </div>
        {/each}
      </div>
      {#each shown as r (spec.path(r))}
        <div class="trow" role="row" style:grid-template-columns={grid}>
          {#each cols as c (c.key)}
            <div role="cell" class:num={c.num}>
              {#if c.key === spec.linkCol}
                <a href={spec.path(r)}>{spec.title(r)}</a>
              {:else}
                {spec.cell(r, c.key)}
              {/if}
            </div>
          {/each}
        </div>
      {:else}
        <p class="empty">no {spec.label} match these filters.</p>
      {/each}
    </div>
  </div>
</div>

<style>
  .table-island {
    display: flex;
    flex-direction: column;
    min-height: 0;
    height: 100%;
    gap: var(--sp-2, 8px);
  }
  .toolbar,
  .chips,
  .presets,
  .prow {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-1, 4px);
  }
  .toolbar {
    gap: var(--sp-2, 8px);
  }
  .count {
    margin-inline-start: auto;
    color: var(--muted, #8a8f94);
    font-variant-numeric: tabular-nums;
  }
  .search {
    min-width: 200px;
  }
  .chip,
  .tool,
  .mode {
    font: inherit;
    padding: 2px 8px;
    border-radius: 999px;
    border: 1px solid var(--line, #2a2d30);
    background: none;
    color: inherit;
    cursor: pointer;
  }
  .chip.on {
    color: var(--primary, #39ff88);
    border-color: currentColor;
  }
  .rule button {
    border: 0;
    background: none;
    color: inherit;
    cursor: pointer;
  }
  .pop {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-2, 8px);
    padding: var(--sp-3, 12px);
    background: var(--surface-2, #15171a);
    border-radius: var(--radius-2, 8px);
  }
  .pop .prow {
    width: 100%;
  }
  .sep {
    flex: 1;
  }
  .tscroll {
    flex: 1;
    min-height: 240px;
    overflow: auto;
  }
  .trow {
    display: grid;
    align-items: center;
    min-height: 32px;
    width: max-content;
    min-width: 100%;
    border-bottom: 1px solid var(--line, #2a2d30);
  }
  .trow > div {
    padding-inline: var(--sp-2, 8px);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .thead {
    position: sticky;
    top: 0;
    z-index: 1;
    background: var(--bg, #0c0d0e);
  }
  .sort {
    font: inherit;
    border: 0;
    background: none;
    color: inherit;
    cursor: pointer;
    padding: 0;
  }
  .num {
    text-align: end;
    font-variant-numeric: tabular-nums;
  }
  .empty {
    color: var(--muted, #8a8f94);
    padding: var(--sp-3, 12px);
  }
</style>
