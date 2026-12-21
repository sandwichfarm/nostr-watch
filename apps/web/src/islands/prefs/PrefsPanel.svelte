<script lang="ts">
  // The preferences rows (mockups js/prefs.js › prefsPanel): one panel for the full page and the drawer, the
  // same store as the status-bar switches. Each `.pref` row is label + changed dot, the control, a reset that
  // only shows when the value differs from its default, and the description.
  import { onMount } from 'svelte'
  import { applyPrefsToRoot, defaults, prefs, SOURCES, type PrefKey } from '../../prefs/index.ts'
  import { DEFAULT_SKIN, SKINS, ensureSkinCss } from '../../styles/skins.ts'
  import { readSlot, writeSlot, isProjection, type Projection } from '../../napplets/policy.ts'
  import { SPEEDS, SPEED_MS, factorLabel, speedFactor } from '../../motion/speed.ts'
  import { LOADER_DELAY } from '../../motion/loader/config.ts'
  import CheckEvery from '../personal/CheckEvery.svelte'
  import { FACTS, FACT_GROUPS, FACT_KEYS } from '../../domain/agreement.ts'
  import ListPicker from '../personal/ListPicker.svelte'
  import {
    NAPPLET_ROW,
    SOURCE_ROW,
    differs,
    freshnessNote,
    stepValue,
    filterRows,
    moveItem,
    panelGroups,
    rowText,
    toggleItem,
    type PanelRow,
  } from './logic.ts'

  let { compact = false, first = '' }: { compact?: boolean; first?: string } = $props()
  const store = prefs()
  const groups = $derived(panelGroups(first))
  const DEF = defaults() as Record<string, unknown>
  const freshness = () =>
    typeof values['nip66.freshness'] === 'number'
      ? (values['nip66.freshness'] as number)
      : (DEF['nip66.freshness'] as number)
  const bumpFreshness = (dir: -1 | 1) => set('nip66.freshness', stepValue(freshness(), dir, 1, 2, 0.05))
  const speedMs = () =>
    typeof values['motion.speedMs'] === 'number'
      ? (values['motion.speedMs'] as number)
      : (DEF['motion.speedMs'] as number)
  // the custom value as typed: saved only when it is a whole number of ms within the bounds
  let msText = $state<string | null>(null)
  const msInvalid = $derived(msText !== null && !validMs(msText))
  function validMs(t: string) {
    const n = Number(t)
    return t.trim() !== '' && Number.isInteger(n) && n >= SPEED_MS.min && n <= SPEED_MS.max
  }
  const typeMs = (t: string) => {
    msText = t
    if (validMs(t)) set('motion.speedMs', Number(t))
  }
  const delayMs = () =>
    typeof values['motion.loaderDelay'] === 'number'
      ? (values['motion.loaderDelay'] as number)
      : (DEF['motion.loaderDelay'] as number)
  const bumpDelay = (dir: -1 | 1) =>
    set(
      'motion.loaderDelay',
      Math.min(LOADER_DELAY.max, Math.max(LOADER_DELAY.min, delayMs() + dir * LOADER_DELAY.step)),
    )
  const HOME_SLOT = 'home'
  const ls = () => {
    try {
      return globalThis.localStorage ?? null
    } catch {
      return null
    }
  }
  // the rows show the visitor's own choices; a link's visit-only override (?scheme=…) is marked, not shown
  let values = $state({ ...store.persisted() } as Record<string, unknown>)
  let overridden = $state(store.overridden() as string[])
  let scheme = $state(document.documentElement.dataset.scheme ?? 'dark')
  let slot = $state<Projection>(readSlot(ls(), HOME_SLOT, 'flat'))
  let storageNow = $state(document.documentElement.dataset.storage ?? '')
  let root: HTMLElement
  let query = $state('')
  let picking = $state(false)

  onMount(() => {
    for (const s of SKINS) ensureSkinCss(s) // each swatch renders its skin in place (.skin-scope)
    return store.subscribe(() => {
      values = { ...store.persisted() }
      overridden = store.overridden()
      scheme = document.documentElement.dataset.scheme ?? scheme
    })
  })
  $effect(() => {
    filterRows(root, query)
  })

  const set = (key: string, v: unknown) => {
    store.set(key as PrefKey, v)
    applyPrefsToRoot(store)
  }
  const list = (key: string) => (Array.isArray(values[key]) ? (values[key] as string[]) : [])
  /** changed from the default by the visitor (a link's visit-only override is not a choice) */
  const changed = (r: PanelRow) => {
    if (r.key === NAPPLET_ROW) return slot !== 'flat'
    if (r.kind === 'sources')
      return (
        differs(values['sources.order'], DEF['sources.order']) ||
        differs(values['sources.enabled'], DEF['sources.enabled'])
      )
    if (r.kind === 'stepper') return differs(freshness(), DEF[r.key])
    if (r.kind === 'speed')
      return differs(values[r.key], DEF[r.key]) || differs(values['motion.speedMs'], DEF['motion.speedMs'])
    return differs(values[r.key], DEF[r.key])
  }
  const choose = (name: string) => {
    if (!isProjection(name)) return
    writeSlot(ls(), HOME_SLOT, name)
    slot = name
  }
  const reset = (r: PanelRow) => {
    if (r.key === NAPPLET_ROW) return choose('flat')
    if (r.kind === 'sources') store.reset('sources.enabled' as PrefKey)
    if (r.kind === 'speed') {
      store.reset('motion.speedMs' as PrefKey)
      msText = null
    }
    store.reset(r.key as PrefKey)
    applyPrefsToRoot(store)
  }
  const pressed = (r: PanelRow, v: string) =>
    r.key === NAPPLET_ROW
      ? slot === v
      : r.kind === 'monitors'
        ? (v === 'custom') === list(r.key).length > 0
        : values[r.key] === v
  const pick = (r: PanelRow, v: string) => {
    if (r.key === NAPPLET_ROW) return choose(v)
    if (r.kind === 'monitors') {
      if (v === 'auto') return set(r.key, [])
      if (!list(r.key).length) location.assign('/monitors/') // custom monitors are chosen on the monitors page
      return
    }
    if (r.kind === 'probes') {
      picking = v === 'lists' && !picking
      if (v === 'lists') return // the mode starts once its lists are chosen
    }
    set(r.key, v)
  }
  const toggleSource = (s: string) => {
    set('sources.enabled', toggleItem(list('sources.enabled'), s, SOURCES, true))
  }
</script>

<div class="prefs" class:compact data-prefs-ui bind:this={root}>
  {#if compact}
    <input
      type="search"
      class="prefsearch"
      placeholder="search settings…"
      aria-label="search settings"
      bind:value={query}
    />
  {/if}
  {#each groups as g (g.id)}
    <section class="pref-group" id={compact ? undefined : `group-${g.id}`} data-group={g.id}>
      <h2 class="px-label pref-group-title" data-reveal="1">{g.label}</h2>
      {#each g.rows as r (r.key)}
        {@const lbl = `pl-${compact ? 'd-' : ''}${r.key.replace('.', '-')}`}
        <div class="pref" data-reveal="2" data-pref={r.key} data-text={rowText(r)}>
          <div class="lbl" id={lbl}>
            {r.label}<i class="changed" class:off={!changed(r)} title="changed from default"></i>
          </div>
          <!-- the numbers row's labels (1,234 · 1 234 · 1.234) are examples, not counts: the display pass skips them -->
          <div class="ctl" class:wide={r.wide} data-raw={r.key === 'appearance.numbers' ? '' : undefined}>
            {#if r.kind === 'skin'}
              <div class="skin-pick" role="group" aria-labelledby={lbl}>
                {#each SKINS as k (k)}
                  <button
                    type="button"
                    aria-pressed={values[r.key] === k}
                    title={`skin: ${k}`}
                    onclick={() => set(r.key, k)}
                    ><span
                      class="skin-swatch skin-scope"
                      data-skin={k}
                      data-scheme={scheme}
                      aria-hidden="true"
                      ><span class="sw-blk"
                        ><span class="sw-line"><span class="sw-dot"></span><span class="sw-bar"></span></span
                        ><span class="sw-txt"></span></span
                      ></span
                    >{k}{k === DEFAULT_SKIN ? ' · default' : ''}</button
                  >
                {/each}
              </div>
            {:else if r.kind === 'toggle'}
              <button
                type="button"
                class="toggle"
                role="switch"
                aria-checked={values[r.key] === true}
                aria-labelledby={lbl}
                onclick={() => set(r.key, values[r.key] !== true)}
              ></button>
            {:else if r.kind === 'sources'}
              <div class="srclist">
                {#each list('sources.order') as s, i (s)}
                  {@const on = list('sources.enabled').includes(s)}
                  <div class="srcrow" data-src={s}>
                    <span class="grip" aria-hidden="true">{i + 1}</span>
                    <div>
                      <div>{SOURCE_ROW[s]?.[0] ?? s}</div>
                      <div class="muted sub">{SOURCE_ROW[s]?.[1] ?? ''}</div>
                    </div>
                    <button
                      type="button"
                      class="iconbtn"
                      aria-label={`move ${SOURCE_ROW[s]?.[0] ?? s} up`}
                      disabled={i === 0}
                      onclick={() => set('sources.order', moveItem(list('sources.order'), i, -1))}>↑</button
                    >
                    <button
                      type="button"
                      class="toggle"
                      role="switch"
                      aria-checked={on}
                      aria-label={`enable ${SOURCE_ROW[s]?.[0] ?? s}`}
                      onclick={() => toggleSource(s)}
                    ></button>
                  </div>
                {/each}
                <div class="muted sub">then the build snapshot (always on, never disabled)</div>
              </div>
            {:else if r.kind === 'stepper'}
              {@const note = freshnessNote(list('sources.enabled'), list('sources.order'))}
              <div class="seg-ctl" role="group" aria-labelledby={lbl} class:inactive={note !== null}>
                <button
                  type="button"
                  aria-label="less late"
                  disabled={freshness() <= 1}
                  onclick={() => bumpFreshness(-1)}>−</button
                >
                <output class="num" aria-live="polite" data-freshness-value>{freshness().toFixed(2)}×</output>
                <button
                  type="button"
                  aria-label="more late"
                  disabled={freshness() >= 2}
                  onclick={() => bumpFreshness(1)}>+</button
                >
              </div>
              {#if note}<div class="muted sub" data-freshness-note>{note}</div>{/if}
            {:else if r.kind === 'delay'}
              <div
                class="seg-ctl"
                role="group"
                aria-labelledby={lbl}
                class:inactive={values['motion.loader'] !== true}
              >
                <button
                  type="button"
                  aria-label="shorter delay"
                  disabled={delayMs() <= LOADER_DELAY.min}
                  onclick={() => bumpDelay(-1)}>−</button
                >
                <output class="num" aria-live="polite" data-delay-value>{delayMs()} ms</output>
                <button
                  type="button"
                  aria-label="longer delay"
                  disabled={delayMs() >= LOADER_DELAY.max}
                  onclick={() => bumpDelay(1)}>+</button
                >
              </div>
            {:else if r.kind === 'every'}
              <CheckEvery />
            {:else if r.kind === 'facts'}
              <div class="facts" role="group" aria-labelledby={lbl}>
                {#each FACT_GROUPS as fg (fg.id)}
                  <div class="fact-line">
                    <span class="faint fact-group">{fg.label}</span>
                    <div class="seg-ctl">
                      {#each FACTS.filter((f) => f.group === fg.id) as f (f.key)}
                        <button
                          type="button"
                          aria-pressed={list(r.key).includes(f.key)}
                          title={f.hint}
                          onclick={() => set(r.key, toggleItem(list(r.key), f.key, FACT_KEYS))}
                          >{f.label}</button
                        >
                      {/each}
                    </div>
                  </div>
                {/each}
              </div>
            {:else if r.kind === 'speed'}
              {@const custom = values[r.key] === 'custom'}
              <div class="speed-ctl">
                <div class="seg-ctl" role="group" aria-labelledby={lbl}>
                  {#each r.options ?? [] as [v, label] (v)}
                    <button
                      type="button"
                      aria-pressed={values[r.key] === v}
                      title={v in SPEEDS
                        ? `${SPEEDS[v as keyof typeof SPEEDS]}× the normal duration`
                        : 'a duration in ms'}
                      onclick={() => set(r.key, v)}>{label}</button
                    >
                  {/each}
                </div>
                {#if custom}
                  <label class="ms-field" class:bad={msInvalid}
                    ><input
                      type="number"
                      inputmode="numeric"
                      min={SPEED_MS.min}
                      max={SPEED_MS.max}
                      step="1"
                      value={msText ?? String(speedMs())}
                      aria-label="custom speed: one block's arrival in ms"
                      aria-invalid={msInvalid}
                      aria-describedby={`${lbl}-ms`}
                      oninput={(e) => typeMs(e.currentTarget.value)}
                      onblur={() => (msText = null)}
                    /><span aria-hidden="true">ms</span></label
                  >
                  <output class="num" data-speed-factor aria-live="polite"
                    >= {factorLabel(speedFactor('custom', speedMs()))}</output
                  >
                {/if}
              </div>
              {#if custom}
                <div class="muted sub" id={`${lbl}-ms`} class:warn={msInvalid}>
                  {msInvalid
                    ? `a whole number from ${SPEED_MS.min} to ${SPEED_MS.max} ms; still using ${speedMs()} ms`
                    : `custom: ${SPEED_MS.min}–${SPEED_MS.max} ms, 500 is normal`}
                </div>
              {/if}
            {:else}
              <div
                class="seg-ctl"
                role="group"
                aria-labelledby={lbl}
                title={overridden.includes(r.key)
                  ? `this visit: ${store.get(r.key as PrefKey)} (set by the link)`
                  : undefined}
              >
                {#each r.options ?? [] as [v, label] (v)}
                  <button
                    type="button"
                    aria-pressed={pressed(r, v)}
                    aria-expanded={r.kind === 'probes' && v === 'lists' ? picking : undefined}
                    onclick={() => pick(r, v)}>{label}</button
                  >
                {/each}
              </div>
              {#if r.kind === 'probes' && picking}
                <div class="probe-lists"><ListPicker onapply={() => (picking = false)} /></div>
              {/if}
            {/if}
          </div>
          <button type="button" class="btn ghost reset" class:off={!changed(r)} onclick={() => reset(r)}
            >reset</button
          >
          <div class="desc">
            {r.desc}{r.key === 'storage.backend' && storageNow ? ` currently: ${storageNow}.` : ''}
          </div>
        </div>
      {/each}
    </section>
  {/each}
</div>

<style>
  /* the freshness stepper: the mockup's segmented control, its value between − and + */
  .seg-ctl output {
    display: inline-flex;
    align-items: center;
    padding: 0 10px;
    min-width: 46px;
    justify-content: center;
    font-size: 12px;
    color: var(--text);
    border-left: 1px solid var(--border);
    border-right: 1px solid var(--border);
  }
  /* the speed presets, then the custom value in ms and its multiplier (the mockups' search-field box) */
  .speed-ctl {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
  }
  .ms-field {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: var(--control-h);
    box-sizing: border-box;
    padding: 0 10px;
    border: 1px solid var(--border);
    border-radius: var(--radius-s);
    background: var(--surface);
    color: var(--muted);
    font-size: 12px;
  }
  .ms-field:focus-within {
    outline: 2px solid var(--live);
    outline-offset: -2px;
  }
  .ms-field.bad {
    border-color: var(--bad);
  }
  .ms-field input {
    all: unset;
    width: 5ch;
    text-align: right;
    color: var(--fg);
    font-variant-numeric: tabular-nums;
    appearance: textfield;
  }
  .ms-field input::-webkit-inner-spin-button,
  .ms-field input::-webkit-outer-spin-button {
    appearance: none;
    margin: 0;
  }
  .speed-ctl output {
    font-size: 12px;
    color: var(--fg);
  }
  .sub.warn {
    color: var(--warn-text);
  }
  .seg-ctl.inactive output {
    color: var(--muted);
  }
  .seg-ctl button:disabled {
    cursor: default;
    color: var(--faint);
  }
  /* the inline styles of mockups js/prefs.js */
  .facts {
    display: grid;
    gap: 6px;
  }
  .fact-line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 10px;
  }
  .fact-group {
    min-width: 7ch;
    font-size: 12px;
  }
  .pref-group-title {
    margin: 18px 0 2px;
  }
  /* style="grid-column: 2 / 3" in the mockup, so it beats the phone and drawer rules (.pref .ctl { 1 / -1 }) */
  .prefs .pref .ctl.wide {
    grid-column: 2 / 3;
  }
  /* except on a phone: the skin swatches and the type and transition options leave the label column 0-20 px wide
     and share its row, so "skin", "type" and "page transition" are drawn under them (the mockup's are). They take
     their own line there, as every other control does at that width; source order keeps the mockup's layout (its
     label wraps to two short lines beside the list). The drawer already puts each control on its own row */
  @media (max-width: 559px) {
    .prefs:not(.compact) .pref:not([data-pref='sources.order']) .ctl.wide {
      grid-column: 1 / -1;
    }
  }
  .off {
    visibility: hidden;
  }
  .sub {
    font-size: 11.5px;
  }
  .prefsearch {
    width: 100%;
    height: 30px;
    padding: 0 10px;
    border: 1px solid var(--border);
    border-radius: var(--radius-s);
    background: var(--surface);
    color: var(--fg);
    margin-bottom: 6px;
    font: inherit;
  }
  .probe-lists {
    max-width: 320px;
    margin-top: 8px;
    padding: 6px;
    border: 1px solid var(--border);
    border-radius: var(--radius-s);
  }
</style>
