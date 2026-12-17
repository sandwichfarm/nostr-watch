<script lang="ts">
  // Preferences UI generated from the registry (M7.2). Same store as the status-bar quick switches.
  import { onMount } from 'svelte'
  import { applyPrefsToRoot, prefs, type PrefDef, type PrefKey } from '../../prefs/index.ts'
  import {
    exportFileName,
    groupedRegistry,
    importSummary,
    moveItem,
    optionLabel,
    sourceLabel,
    toggleItem,
  } from './logic.ts'

  let { compact = false } = $props()
  const store = prefs()
  const groups = groupedRegistry()
  let values = $state({ ...store.all() } as Record<string, unknown>)
  let overridden = $state(store.overridden() as string[])
  let note = $state('')

  onMount(() =>
    store.subscribe(() => {
      values = { ...store.all() }
      overridden = store.overridden()
    }),
  )

  const set = (key: string, v: unknown) => {
    store.set(key as PrefKey, v)
    applyPrefsToRoot(store)
  }
  const list = (key: string) => (Array.isArray(values[key]) ? (values[key] as string[]) : [])
  const label = (d: PrefDef, v: string) => (d.key.startsWith('sources.') ? sourceLabel(v) : optionLabel(v))

  const previewStore = (skin: string) =>
    ({
      ...store,
      get: (k: PrefKey) => (k === 'appearance.skin' ? skin : store.get(k)),
      all: () => ({ ...store.all(), 'appearance.skin': skin }),
    }) as typeof store
  // Live preview: hovering or focusing a skin applies it until the pointer leaves.
  function preview(skin: string | null) {
    applyPrefsToRoot(skin ? previewStore(skin) : store)
  }

  function exportPrefs() {
    const url = URL.createObjectURL(new Blob([store.exportJson()], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = exportFileName()
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  async function importPrefs(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0]
    if (!file || file.size > 64 * 1024) return void (note = 'file too large or missing')
    note = importSummary(store.importJson(await file.text()))
    applyPrefsToRoot(store)
  }
</script>

<div class="prefs" class:compact data-prefs-ui>
  {#each groups as g (g.group)}
    <section class="pref-group" aria-labelledby={`pg-${g.group}`}>
      <h2 id={`pg-${g.group}`} class="pref-group-title">{g.group}</h2>
      {#each g.defs as d (d.key)}
        <div class="pref-row" data-pref={d.key}>
          <span class="pref-label" id={`pl-${d.key}`}>
            {d.label}
            {#if overridden.includes(d.key)}<span class="pref-note" title="set by the URL for this visit"
                >url</span
              >{/if}
          </span>
          <div class="pref-control" role="group" aria-labelledby={`pl-${d.key}`}>
            {#if d.type === 'enum' && d.key === 'appearance.skin'}
              <div class="swatches">
                {#each d.options as o (o)}
                  <button
                    type="button"
                    class="swatch"
                    class:on={values[d.key] === o}
                    aria-pressed={values[d.key] === o}
                    onclick={() => set(d.key, o)}
                    onpointerenter={() => preview(o)}
                    onpointerleave={() => preview(null)}
                    onfocus={() => preview(o)}
                    onblur={() => preview(null)}>{optionLabel(o)}</button
                  >
                {/each}
              </div>
            {:else if d.type === 'enum'}
              <select
                class="in"
                value={values[d.key]}
                onchange={(e) => set(d.key, e.currentTarget.value)}
                aria-labelledby={`pl-${d.key}`}
              >
                {#each d.options as o (o)}<option value={o}>{optionLabel(o)}</option>{/each}
              </select>
            {:else if d.type === 'bool'}
              <input
                type="checkbox"
                checked={values[d.key] === true}
                onchange={(e) => set(d.key, e.currentTarget.checked)}
                aria-labelledby={`pl-${d.key}`}
              />
            {:else if d.type === 'number'}
              <input
                class="in num"
                type="number"
                min={d.min}
                max={d.max}
                value={values[d.key]}
                onchange={(e) => set(d.key, Number(e.currentTarget.value))}
                aria-labelledby={`pl-${d.key}`}
              />
            {:else if d.type === 'list' && d.options && d.ordered}
              <ol class="order">
                {#each list(d.key) as v, i (v)}
                  <li>
                    <span>{label(d, v)}</span>
                    <button
                      type="button"
                      aria-label={`move ${label(d, v)} up`}
                      disabled={i === 0}
                      onclick={() => set(d.key, moveItem(list(d.key), i, -1))}>↑</button
                    >
                    <button
                      type="button"
                      aria-label={`move ${label(d, v)} down`}
                      disabled={i === list(d.key).length - 1}
                      onclick={() => set(d.key, moveItem(list(d.key), i, 1))}>↓</button
                    >
                  </li>
                {/each}
              </ol>
            {:else if d.type === 'list' && d.options}
              {#each d.options as o (o)}
                <label class="chk"
                  ><input
                    type="checkbox"
                    checked={list(d.key).includes(o)}
                    onchange={(e) => {
                      set(d.key, toggleItem(list(d.key), o, d.options!, d.key === 'sources.enabled'))
                      e.currentTarget.checked = (store.get(d.key as PrefKey) as string[]).includes(o)
                    }}
                  />{label(d, o)}</label
                >
              {/each}
            {:else}
              <span class="muted"
                >{list(d.key).length ? `${list(d.key).length} selected` : 'build defaults'} ·
                <a href="/monitors/">choose on the monitors page</a></span
              >
            {/if}
          </div>
        </div>
      {/each}
    </section>
  {/each}
  <div class="pref-actions">
    <button type="button" onclick={exportPrefs}>export</button>
    <label class="import"
      >import <input type="file" accept="application/json,.json" onchange={importPrefs} /></label
    >
    <button
      type="button"
      onclick={() => (store.reset(), applyPrefsToRoot(store), (note = 'reset to defaults'))}>reset all</button
    >
    {#if note}<span class="muted" role="status">{note}</span>{/if}
  </div>
</div>

<style>
  .prefs {
    display: grid;
    gap: 16px;
  }
  .pref-group-title {
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--muted, inherit);
    margin: 0 0 4px;
  }
  .pref-row {
    display: grid;
    grid-template-columns: minmax(140px, 220px) 1fr;
    gap: 12px;
    align-items: center;
    padding: 6px 0;
  }
  .compact .pref-row {
    grid-template-columns: 1fr;
    gap: 4px;
  }
  .pref-note {
    font-size: 10px;
    margin-left: 6px;
    color: var(--accent);
  }
  .swatches {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .swatch,
  .pref-actions button,
  .order button {
    font: inherit;
    padding: 2px 8px;
    border-radius: var(--radius-sm, 4px);
    background: var(--surface-2);
    color: var(--fg);
    border: 0;
    cursor: pointer;
  }
  .swatch.on {
    outline: 1px solid var(--primary);
  }
  .order {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 4px;
  }
  .order li {
    display: flex;
    gap: 6px;
    align-items: center;
  }
  .order li span {
    min-width: 64px;
  }
  .chk {
    margin-right: 12px;
    display: inline-flex;
    gap: 4px;
    align-items: center;
  }
  .pref-actions {
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
  }
  .import input {
    position: absolute;
    opacity: 0;
    width: 1px;
    height: 1px;
  }
  .import {
    cursor: pointer;
    padding: 2px 8px;
    background: var(--surface-2);
    border-radius: var(--radius-sm, 4px);
  }
</style>
