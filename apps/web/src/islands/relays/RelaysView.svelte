<script lang="ts">
  // Relays island (M6.4–M6.7): virtualized table, cards and charts over the snapshot, kept live by NIP-66.
  // State lives in the URL; presets persist locally; rows flash exactly like the old site (motion/flash.ts).
  import { onMount } from 'svelte'
  import {
    Virtualizer,
    elementScroll,
    observeElementOffset,
    observeElementRect,
  } from '@tanstack/virtual-core'
  import type { RelayRow as SnapshotRelay } from '../../table/row.ts'
  import { relayFields, COLUMNS, DEFAULT_COLUMNS, columnByKey, access } from '../../table/fields.ts'
  import { createEngine } from '../../table/engine.ts'
  import { OPS, countRules, describeRule, isGroup, type Group, type Rule } from '../../table/query.ts'
  import { decodeState, encodeState, type TableState, type View } from '../../table/url-state.ts'
  import { createPresets } from '../../table/presets.ts'
  import { relayHue } from '../../domain/colors.ts'
  import { relayPath } from '../../domain/relay-path.ts'
  import { createFlasher } from '../../motion/flash.ts'
  import { prefs } from '../../prefs/store.ts'
  import { getRuntime } from '../../runtime/store.ts'
  import { relayKey } from '../../sources/contract.ts'
  import Identicon from '../../ui/Identicon.svelte'
  import StateDot from '../../ui/StateDot.svelte'
  import JsonView from './JsonView.svelte'
  import SourcePopover from '../shell/SourcePopover.svelte'
  import { healthBySource } from '../shell/statusbar-logic.ts'
  import { byKey, mergePatch, startLive } from './live.ts'

  let { relays, liveRelays = [] }: { relays: SnapshotRelay[]; liveRelays?: string[] } = $props()

  const fields = relayFields()
  const colKeys = COLUMNS.map((c) => c.key)
  const search = (r: SnapshotRelay) => `${r.host} ${r.name ?? ''} ${r.software.family ?? ''} ${r.cc ?? ''}`
  // svelte-ignore state_referenced_locally
  const engine = createEngine(relays, fields, search) // snapshot rows are fixed for the page; live data patches them
  const store = typeof localStorage === 'undefined' ? null : localStorage
  const presets = createPresets(store, fields, colKeys, { ns: 'relays' })

  let st: TableState = $state(decodeState(new URLSearchParams(), fields, colKeys))
  let version = $state(0) // bumps when live data changes the rows
  let frozen: string[] | null = null // display order held while rows flash
  let pop: 'filter' | 'cols' | 'presets' | 'sources' | null = $state(null)
  let draft: Rule = $state({ f: 'open', op: 'lt', v: 400 })
  let presetName = $state('')
  let presetList = $state(presets.filters())
  let colSets = $state(presets.columnSets())
  let scrollEl: HTMLDivElement | undefined = $state()
  let items: { index: number; start: number; key: string | number | bigint }[] = $state([])
  let total = $state(0)

  const cols = $derived((st.cols ?? DEFAULT_COLUMNS).map((k) => columnByKey(k)!).filter(Boolean))
  const result = $derived.by(() => {
    void version
    return engine.run({ filter: st.filter, search: st.q, sort: st.sort })
  })
  const shown = $derived.by(() => {
    if (!frozen) return result
    const m = byKey(result)
    return frozen.map((k) => m.get(k)).filter((r): r is SnapshotRelay => !!r)
  })

  function push(next: Partial<TableState>) {
    st = { ...st, ...next }
    const q = encodeState(st).toString()
    history.replaceState(history.state, '', `${location.pathname}${q ? `?${q}` : ''}`)
  }
  type HealthLike = { get(): Record<string, { source: string; state: string }> }
  /** Same health map the status bar passes to its popover (router health, when the shell installed it). */
  const sourceHealth = (): Record<string, string> => {
    const h = (globalThis as { __nwHealth?: HealthLike }).__nwHealth
    return h ? healthBySource(h.get()) : {}
  }
  const sortBy = (key: string) =>
    push({
      sort: st.sort?.key === key ? { key, dir: st.sort.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' },
    })
  const setView = (view: View) => push({ view })
  const applyPreset = (id: string) => {
    const p = presets.filters().find((x) => x.id === id)
    if (p) push({ filter: structuredClone($state.snapshot(p.filter)) as Group, preset: p.id })
  }
  const addRule = () => {
    push({ filter: { ...st.filter, items: [...st.filter.items, { ...draft }] }, preset: null })
  }
  const removeRule = (i: number) =>
    push({ filter: { ...st.filter, items: st.filter.items.filter((_, j) => j !== i) }, preset: null })
  const toggleMode = () => push({ filter: { ...st.filter, mode: st.filter.mode === 'and' ? 'or' : 'and' } })
  const savePreset = () => {
    if (!presetName.trim()) return
    const p = presets.saveFilter(presetName, $state.snapshot(st.filter) as Group)
    presetList = presets.filters()
    presetName = ''
    push({ preset: p.id })
  }
  const toggleCol = (k: string) => {
    const cur = st.cols ?? DEFAULT_COLUMNS
    push({ cols: cur.includes(k) ? cur.filter((c) => c !== k) : [...cur, k] })
  }
  const moveCol = (k: string, by: number) => {
    const cur = [...(st.cols ?? DEFAULT_COLUMNS)]
    const i = cur.indexOf(k)
    const j = i + by
    if (i < 0 || j < 0 || j >= cur.length) return
    cur.splice(i, 1)
    cur.splice(j, 0, k)
    push({ cols: cur })
  }
  const saveCols = () => {
    if (!presetName.trim()) return
    presets.saveColumns(presetName, st.cols ?? DEFAULT_COLUMNS)
    colSets = presets.columnSets()
    presetName = ''
  }

  const fmtMs = (v: number | null) => (v == null ? '—' : String(v))
  const ago = (t: number) => {
    const s = Math.max(0, Math.floor(Date.now() / 1000) - t)
    return s < 90
      ? `${s}s`
      : s < 5400
        ? `${Math.round(s / 60)}m`
        : s < 129600
          ? `${Math.round(s / 3600)}h`
          : `${Math.round(s / 86400)}d`
  }
  const CELL_OF: Record<string, string[]> = {
    state: ['state'],
    rtt: ['open', 'read', 'write'],
    nips: ['nips'],
    seenBy: ['seen'],
    lastSeen: ['last'],
    software: ['software'],
  }

  onMount(() => {
    st = decodeState(new URLSearchParams(location.search), fields, colKeys)
    const imp = presets.importParam(new URLSearchParams(location.search).get('import'))
    if (imp) {
      presetList = presets.filters()
      push({ filter: imp.filter, preset: imp.id })
    }
    // hide the static (no-JS) table now that the island has the full dataset
    document.querySelectorAll<HTMLElement>('[data-static-relays]').forEach((el) => (el.hidden = true))

    const v = new Virtualizer<HTMLDivElement, HTMLDivElement>({
      count: shown.length,
      getScrollElement: () => scrollEl ?? null,
      estimateSize: () => 32,
      overscan: 12,
      observeElementRect,
      observeElementOffset,
      scrollToFn: elementScroll,
      getItemKey: (i) => relayKey(shown[i]?.url ?? String(i)),
      onChange: (inst) => {
        items = inst.getVirtualItems()
        total = inst.getTotalSize()
      },
    })
    const cleanup = v._didMount()
    $effect.root(() => {
      $effect(() => {
        v.setOptions({ ...v.options, count: shown.length })
        v._willUpdate()
        items = v.getVirtualItems()
        total = v.getTotalSize()
      })
    })

    const flasher = createFlasher({
      mode: () => (document.documentElement.dataset.motion as 'full' | 'reduced' | 'off') ?? 'full',
      enabled: () => prefs().get('motion.flash') !== 'off',
    })
    let stopLive = () => {}
    const live = prefs().get('table.live') !== false
    const enabled = prefs().get('sources.enabled') as string[]
    if (live && enabled.includes('nip66') && liveRelays.length) {
      stopLive = startLive(getRuntime(), liveRelays, (patches) => {
        const rows = engine.rows()
        const idx = byKey(rows)
        const changes: { key: string; changed: string[] }[] = []
        for (const p of patches) {
          const k = relayKey(p.url)
          const cur = idx.get(k)
          if (!cur) continue
          const { row, changed } = mergePatch(cur, p)
          if (!changed.length) continue
          idx.set(k, row)
          changes.push({ key: k, changed })
        }
        if (!changes.length) return
        frozen ??= shown.map((r) => relayKey(r.url)) // hold positions while flashing
        engine.setRows([...idx.values()])
        version++
        queueMicrotask(() => {
          for (const c of changes) {
            const row = scrollEl?.querySelector<HTMLElement>(`[data-key="${CSS.escape(c.key)}"]`)
            if (!row) continue
            const cells = c.changed
              .flatMap((k) => CELL_OF[k] ?? [])
              .map((col) => row.querySelector<HTMLElement>(`[data-col="${col}"]`))
            flasher.flash(
              row,
              cells.filter((x): x is HTMLElement => !!x),
            )
          }
        })
        setTimeout(() => {
          frozen = null
          version++
        }, 1050)
      })
    }
    return () => {
      cleanup()
      stopLive()
    }
  })
</script>

<div class="relays-island">
  <div class="toolbar" data-reveal="toolbar">
    <input
      class="search"
      type="search"
      placeholder="search hosts, names, software"
      aria-label="search relays"
      value={st.q}
      oninput={(e) => push({ q: e.currentTarget.value.slice(0, 128) })}
    />
    <div class="presets" role="group" aria-label="presets">
      {#each presetList.filter((p) => p.pinned) as p (p.id)}
        <button class="chip" class:on={st.preset === p.id} onclick={() => applyPreset(p.id)}>{p.name}</button>
      {/each}
      <button
        class="chip ghost"
        onclick={() => (pop = pop === 'presets' ? null : 'presets')}
        aria-expanded={pop === 'presets'}>presets…</button
      >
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
    <button
      class="tool"
      data-toolbar-sources
      onclick={() => (pop = pop === 'sources' ? null : 'sources')}
      aria-expanded={pop === 'sources'}>sources</button
    >
    <div class="views" role="tablist" aria-label="view">
      {#each ['table', 'cards', 'map', 'globe', 'charts'] as const as v}
        <button role="tab" aria-selected={st.view === v} class:on={st.view === v} onclick={() => setView(v)}
          >{v}</button
        >
      {/each}
    </div>
    <span class="count" aria-live="polite">{shown.length} shown of {relays.length}</span>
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
      <select
        bind:value={draft.f}
        aria-label="field"
        onchange={() => (draft.op = OPS[fields[draft.f]!.type][0]!)}
      >
        {#each Object.entries(fields) as [k, fd]}<option value={k}>{fd.label}</option>{/each}
      </select>
      <select bind:value={draft.op} aria-label="operator">
        {#each OPS[fields[draft.f]!.type] as op}<option value={op}>{op}</option>{/each}
      </select>
      {#if fields[draft.f]!.type === 'enum'}
        <select aria-label="value" onchange={(e) => (draft.v = [e.currentTarget.value])}>
          <option value="">choose…</option>
          {#each fields[draft.f]!.options?.(relays) ?? [] as o}<option value={o}>{o}</option>{/each}
        </select>
      {:else if fields[draft.f]!.type === 'bool'}
        <select aria-label="value" onchange={(e) => (draft.v = e.currentTarget.value === 'true')}>
          <option value="true">yes</option><option value="false">no</option>
        </select>
      {:else}
        <input
          aria-label="value"
          value={Array.isArray(draft.v) ? draft.v.join(',') : String(draft.v ?? '')}
          oninput={(e) => {
            const t = fields[draft.f]!.type
            const raw = e.currentTarget.value.slice(0, 128)
            draft.v =
              t === 'nips' || (t === 'num' && draft.op === 'between')
                ? raw.split(',').map(Number)
                : t === 'num'
                  ? Number(raw)
                  : raw
          }}
        />
      {/if}
      <button class="tool" onclick={addRule}>add rule</button>
      <span class="sep"></span>
      <input placeholder="preset name" aria-label="preset name" bind:value={presetName} maxlength="48" />
      <button class="tool" onclick={savePreset} disabled={!presetName.trim()}>save as preset</button>
    </div>
  {:else if pop === 'sources'}
    <div class="pop" data-testid="toolbar-sources">
      <SourcePopover health={sourceHealth()} />
    </div>
  {:else if pop === 'presets'}
    <div class="pop" role="dialog" aria-label="presets">
      {#each presetList as p (p.id)}
        <div class="prow">
          <button class="chip" onclick={() => applyPreset(p.id)}>{p.name}</button>
          {#if !p.builtin}
            <button
              onclick={() => {
                presets.pin(p.id, !p.pinned)
                presetList = presets.filters()
              }}>{p.pinned ? 'unpin' : 'pin'}</button
            >
            <button
              onclick={() => {
                presets.move(p.id, -1)
                presetList = presets.filters()
              }}
              aria-label="move up">↑</button
            >
            <button
              onclick={() => {
                presets.move(p.id, 1)
                presetList = presets.filters()
              }}
              aria-label="move down">↓</button
            >
            <button
              onclick={() => {
                const n = prompt('rename preset', p.name)
                if (n) {
                  presets.rename(p.id, n)
                  presetList = presets.filters()
                }
              }}>rename</button
            >
            <button
              onclick={() => {
                presets.remove(p.id)
                presetList = presets.filters()
              }}>delete</button
            >
          {/if}
          <button
            onclick={() =>
              navigator.clipboard?.writeText(
                presets.exportUrl(p.id, location.origin + location.pathname) ?? '',
              )}>copy link</button
          >
        </div>
      {/each}
    </div>
  {:else if pop === 'cols'}
    <div class="pop" role="dialog" aria-label="columns">
      {#each COLUMNS as c}
        <label class="prow">
          <input
            type="checkbox"
            checked={(st.cols ?? DEFAULT_COLUMNS).includes(c.key)}
            onchange={() => toggleCol(c.key)}
          />
          {c.label}
          <button
            onclick={(e) => {
              e.preventDefault()
              moveCol(c.key, -1)
            }}
            aria-label="move left">←</button
          >
          <button
            onclick={(e) => {
              e.preventDefault()
              moveCol(c.key, 1)
            }}
            aria-label="move right">→</button
          >
        </label>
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

  {#if st.view === 'table'}
    <div class="vtable" role="table" aria-label="relays" aria-rowcount={shown.length}>
      <div
        class="vrow vhead"
        role="row"
        style:grid-template-columns={cols.map((c) => `${c.width}px`).join(' ')}
      >
        {#each cols as c (c.key)}
          <button
            role="columnheader"
            class:num={c.num}
            aria-sort={st.sort?.key === c.key ? (st.sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
            onclick={() => sortBy(c.key)}
            >{c.label}{st.sort?.key === c.key ? (st.sort.dir === 'asc' ? ' ↑' : ' ↓') : ''}</button
          >
        {/each}
      </div>
      <div class="vscroll" bind:this={scrollEl} data-testid="relays-scroll">
        <div style:height={`${total}px`} style:position="relative">
          {#each items as it (it.key)}
            {@const r = shown[it.index]}
            {#if r}
              <div
                class="vrow"
                role="row"
                data-key={relayKey(r.url)}
                data-relay={r.url}
                style:transform={`translateY(${it.start}px)`}
                style:grid-template-columns={cols.map((c) => `${c.width}px`).join(' ')}
                style:--relay-hue={relayHue(r.host)}
              >
                {#each cols as c (c.key)}
                  <div role="cell" data-col={c.key} class:num={c.num}>
                    {#if c.key === 'host'}
                      <a class="relay-link" href={relayPath(r.url)}
                        ><Identicon seed={r.host} hue={relayHue(r.host)} /><span class="host"
                          >{r.url.replace(/^wss?:\/\//, '')}</span
                        ></a
                      >
                    {:else if c.key === 'state'}<StateDot state={r.state} /> {r.state}
                    {:else if c.key === 'open'}{fmtMs(r.rtt.open)}
                    {:else if c.key === 'read'}{fmtMs(r.rtt.read)}
                    {:else if c.key === 'write'}{fmtMs(r.rtt.write)}
                    {:else if c.key === 'software'}{r.software.family ?? '—'}
                      <span class="muted">{r.software.version ?? ''}</span>
                    {:else if c.key === 'nips'}{r.nips.length}
                    {:else if c.key === 'cc'}{r.cc ?? '—'}
                    {:else if c.key === 'access'}<span class="acc acc-{access(r)}">{access(r)}</span>
                    {:else if c.key === 'seen'}{r.seenBy}
                    {:else if c.key === 'last'}{ago(r.lastSeen)}
                    {/if}
                  </div>
                {/each}
              </div>
            {/if}
          {/each}
        </div>
      </div>
    </div>
  {:else if st.view === 'cards'}
    <div class="cards">
      {#each shown.slice(0, 240) as r (r.url)}
        <article class="card" data-key={relayKey(r.url)} style:--relay-hue={relayHue(r.host)}>
          <a class="relay-link" href={relayPath(r.url)}
            ><Identicon seed={r.host} hue={relayHue(r.host)} /><span class="host">{r.host}</span></a
          >
          <div class="vit">
            <span><StateDot state={r.state} /> {r.state}</span><span data-col="open"
              >{fmtMs(r.rtt.open)} ms</span
            ><span>{r.software.family ?? '—'}</span>
          </div>
          <details><summary>raw</summary><JsonView value={r} /></details>
        </article>
      {/each}
    </div>
  {:else if st.view === 'charts'}
    {@const buckets = [100, 250, 500, 1000, 2000, Infinity]}
    {@const counts = buckets.map(
      (b, i) =>
        shown.filter((r) => r.rtt.open != null && r.rtt.open <= b && r.rtt.open > (buckets[i - 1] ?? -1))
          .length,
    )}
    {@const max = Math.max(1, ...counts)}
    <figure class="chart">
      <figcaption>open latency distribution (ms)</figcaption>
      <svg viewBox="0 0 360 140" role="img" aria-label="open latency histogram">
        {#each counts as n, i}
          <rect x={i * 60 + 6} y={120 - (n / max) * 110} width="48" height={(n / max) * 110} class="bar" />
          <text x={i * 60 + 30} y="135" text-anchor="middle"
            >{buckets[i] === Infinity ? '>2s' : `≤${buckets[i]}`}</text
          >
          <text x={i * 60 + 30} y={116 - (n / max) * 110} text-anchor="middle">{n}</text>
        {/each}
      </svg>
    </figure>
  {:else}
    <!-- map / globe: filled by the napplet slot (M9). The slot reads the current filter from the URL. -->
    <div class="napplet-slot" data-napplet-slot={st.view === 'globe' ? 'monitor-globe' : 'monitor-map'}>
      <p class="muted">the {st.view} view loads its napplet here.</p>
    </div>
  {/if}
</div>

<style>
  .relays-island {
    display: flex;
    flex-direction: column;
    min-height: 0;
    height: 100%;
    gap: var(--sp-2, 8px);
  }
  .toolbar,
  .chips,
  .presets,
  .views,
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
    min-width: 220px;
  }
  .chip,
  .tool,
  .views button,
  .mode {
    font: inherit;
    padding: 2px 8px;
    border-radius: 999px;
    border: 1px solid var(--line, #2a2d30);
    background: none;
    color: inherit;
    cursor: pointer;
  }
  .chip.on,
  .views button.on {
    color: var(--primary, #39ff88);
    border-color: currentColor;
  }
  .chip.ghost {
    opacity: 0.8;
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
  .vtable {
    display: flex;
    flex-direction: column;
    min-height: 0;
    flex: 1;
  }
  .vscroll {
    overflow: auto;
    flex: 1;
    min-height: 240px;
    contain: strict;
  }
  .vrow {
    display: grid;
    align-items: center;
    height: 32px;
    width: max-content;
    min-width: 100%;
    position: absolute;
    inset-inline: 0;
    top: 0;
  }
  .vhead {
    position: sticky;
    z-index: 1;
    background: var(--bg, #0c0d0e);
  }
  .vhead button {
    font: inherit;
    text-align: start;
    background: none;
    border: 0;
    color: var(--muted, #8a8f94);
    cursor: pointer;
    padding: 0 8px;
  }
  [role='cell'] {
    padding: 0 8px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .num {
    text-align: end;
    font-variant-numeric: tabular-nums;
  }
  .relay-link {
    display: inline-flex;
    gap: 6px;
    align-items: center;
    color: inherit;
    text-decoration: none;
  }
  .relay-link:hover .host,
  .relay-link:focus-visible .host {
    text-decoration: underline;
  }
  .muted {
    color: var(--muted, #8a8f94);
  }
  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 240px), 1fr));
    gap: var(--sp-2, 8px);
    overflow: auto;
  }
  .card {
    padding: var(--sp-3, 12px);
    background: var(--surface-1, #121416);
    border-radius: var(--radius-2, 8px);
    display: grid;
    gap: 6px;
  }
  .vit {
    display: flex;
    gap: 10px;
    flex-wrap: wrap;
    font-variant-numeric: tabular-nums;
  }
  .chart svg {
    width: 100%;
    max-width: 720px;
  }
  .bar {
    fill: var(--primary, #39ff88);
    opacity: 0.8;
  }
  .chart text {
    font-size: 9px;
    fill: currentColor;
  }
</style>
