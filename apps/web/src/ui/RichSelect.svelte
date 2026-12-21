<script lang="ts" module>
  /** One choice. `group` sorts it under a heading; `desc` is a second, muted line; `count` a right-hand figure. */
  export type RichOption = { value: string; label?: string; desc?: string; count?: number; group?: string }
  /** A command at the foot of the list (e.g. "create preset → from current view"): reachable like an option. */
  export type RichAction = { id: string; label: string; desc?: string; run: () => void }
  let uid = 0
  /** the top layer where the browser has it; elsewhere (old engines, jsdom) a plain fixed panel */
  const topLayer = typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype
</script>

<script lang="ts">
  // The shared rich dropdown (qol items 13 and 19): an ARIA combobox over a listbox, in the command palette's
  // style (shell.css › .palette). Two shapes:
  //  - `popup`: a select-like trigger (role combobox) that opens a panel with a type-to-filter input, grouped
  //    options with descriptions, and an actions section. Single choice.
  //  - `inline`: always open, for filter values. A filter input over a wrapping listbox of chips, most common
  //    first with counts, the selected ones pinned first (also values the list does not offer, so nothing
  //    applied is ever invisible), "show all (N)" for the rest. Multiple choice; `custom` admits typed values.
  // Keyboard (both): ↑ ↓ Home End move, Enter picks (or runs the action), Esc closes or clears; inline also takes
  // Backspace on an empty input to drop the last selected value and "50, 59" + Enter to add several.
  // The popup panel uses the Popover API (top layer), so a scrolling or clipped parent never cuts it off.
  import { tick } from 'svelte'
  import { cssRect, cssViewport } from '../prefs/scale'

  let {
    options,
    value,
    onchange,
    label,
    mode = 'popup',
    placeholder = '',
    actions = [],
    actionsLabel = 'actions',
    custom,
    limit = 24,
    filterable = true,
    class: cls = '',
  }: {
    options: RichOption[]
    /** a string (popup) or the selected strings (inline) */
    value: string | string[]
    onchange: (v: string & string[]) => void
    /** the accessible name */
    label: string
    mode?: 'popup' | 'inline'
    /** popup: the trigger's text with nothing chosen; inline: the filter input's placeholder */
    placeholder?: string
    actions?: RichAction[]
    actionsLabel?: string
    /** inline: normalise a typed value the list lacks, or null to refuse it */
    custom?: (typed: string) => string | null
    /** inline: options shown before "show all" (selected ones always show) */
    limit?: number
    /** inline: offer the filter input (a short fixed list needs none) */
    filterable?: boolean
    class?: string
  } = $props()

  const id = `rs-${++uid}`
  const inline = $derived(mode === 'inline')
  const chosen = $derived(Array.isArray(value) ? value : value ? [value] : [])
  const byValue = $derived(new Map(options.map((o) => [o.value, o])))
  const text = (o: RichOption) => o.label ?? o.value

  let open = $state(false)
  let q = $state('')
  let active = $state(-1)
  /** the visitor moved the highlight: Enter takes it even when the query is also a valid typed value */
  let steered = $state(false)
  let all = $state(false)
  let trigger: HTMLButtonElement | undefined = $state()
  let input: HTMLInputElement | undefined = $state()
  let panel: HTMLDivElement | undefined = $state()
  let listEl: HTMLDivElement | undefined = $state()
  let at = $state({ top: 0, left: 0, width: 0 })

  const needle = $derived(q.trim().toLowerCase())
  const hit = (o: RichOption) =>
    !needle ||
    o.value.toLowerCase().includes(needle) ||
    text(o).toLowerCase().includes(needle) ||
    !!o.desc?.toLowerCase().includes(needle)
  /** exact match first, then prefix, then anywhere; shorter first within each (stable otherwise) */
  const rank = (o: RichOption) => {
    const t = text(o).toLowerCase()
    const v = o.value.toLowerCase()
    return t === needle || v === needle ? 0 : t.startsWith(needle) || v.startsWith(needle) ? 1 : 2
  }

  /** what the list shows, in order: (inline) selected first, then matches, exact ones first */
  const list = $derived.by((): RichOption[] => {
    const m = options.filter(hit)
    if (needle) m.sort((a, b) => rank(a) - rank(b) || text(a).length - text(b).length)
    if (!inline) return m
    const pinned = chosen.map((v) => byValue.get(v) ?? { value: v })
    const rest = m.filter((o) => !chosen.includes(o.value))
    return [...pinned, ...(all || needle ? rest : rest.slice(0, Math.max(0, limit - pinned.length)))]
  })
  const restCount = $derived(inline ? options.filter((o) => !chosen.includes(o.value)).length : 0)
  const hidden = $derived(
    inline && !needle ? restCount - list.filter((o) => !chosen.includes(o.value)).length : 0,
  )
  const acts = $derived(actions.filter((a) => !needle || a.label.toLowerCase().includes(needle)))
  /** headings in first-seen order (popup) */
  const groups = $derived.by(() => {
    const out: { name: string; items: { o: RichOption; i: number }[] }[] = []
    list.forEach((o, i) => {
      const name = o.group ?? ''
      const g = out.find((x) => x.name === name) ?? (out.push({ name, items: [] }), out.at(-1)!)
      g.items.push({ o, i })
    })
    return out
  })
  const total = $derived(list.length + (inline ? 0 : acts.length))
  const optId = (i: number) => `${id}-o${i}`
  const current = $derived(inline ? '' : byValue.get(String(value)) ? text(byValue.get(String(value))!) : '')

  function emit(next: string[]) {
    onchange((inline ? next : (next[0] ?? '')) as string & string[])
  }
  function toggle(v: string) {
    if (!inline) {
      emit([v])
      close(true)
      return
    }
    emit(chosen.includes(v) ? chosen.filter((x) => x !== v) : [...chosen, v])
    // selected chips are pinned first, so the list reorders: keep the highlight on the value just toggled
    if (active >= 0)
      void tick().then(() => {
        const i = list.findIndex((o) => o.value === v)
        if (i >= 0) active = i
      })
  }
  function pick(i: number) {
    if (i < list.length) toggle(list[i]!.value)
    else {
      const a = acts[i - list.length]
      if (!a) return
      close(true)
      a.run()
    }
  }
  function move(to: number) {
    if (!total) return void (active = -1)
    active = Math.max(0, Math.min(total - 1, to))
    steered = true
    void tick().then(() => document.getElementById(optId(active))?.scrollIntoView?.({ block: 'nearest' }))
  }
  /** inline Enter: the highlighted chip, else each typed token (an option's value or label, or a custom value) */
  function enterInline() {
    if (active >= 0 && (steered || !needle)) return pick(active)
    const tokens = q
      .split(/[,\s]+/)
      .map((t) => t.trim())
      .filter(Boolean)
    if (!tokens.length) return
    const add: string[] = []
    for (const t of tokens) {
      const lc = t.toLowerCase()
      const o = options.find((x) => x.value.toLowerCase() === lc || text(x).toLowerCase() === lc)
      const v = o?.value ?? custom?.(t) ?? null
      if (v != null && !chosen.includes(v) && !add.includes(v)) add.push(v)
    }
    if (add.length) emit([...chosen, ...add])
    else if (tokens.length === 1 && active >= 0) return pick(active)
    q = ''
    active = -1
    steered = false
  }
  function onkey(e: KeyboardEvent) {
    const k = e.key
    if (k === 'ArrowDown') move(active < 0 ? 0 : active + 1)
    else if (k === 'ArrowUp') move(active < 0 ? total - 1 : active - 1)
    else if (k === 'Home' && (!inline || !q)) move(0)
    else if (k === 'End' && (!inline || !q)) move(total - 1)
    else if (k === 'Enter') {
      if (inline) enterInline()
      else if (active >= 0) pick(active)
    } else if (k === ' ' && inline && !filterable) {
      if (active >= 0) pick(active)
    } else if (k === 'Escape') {
      if (inline) {
        if (!q) return
        q = ''
        active = -1
      } else close(true)
      e.stopPropagation()
    } else if (k === 'Backspace' && inline && !q && chosen.length) {
      emit(chosen.slice(0, -1))
    } else if (k === 'Tab' && !inline) {
      close(false)
      return
    } else return
    e.preventDefault()
  }
  function oninput(e: Event) {
    q = (e.currentTarget as HTMLInputElement).value.slice(0, 64)
    steered = false
    active = list.length || acts.length ? 0 : -1
  }

  // ---- popup ----
  async function show(seed = '') {
    if (open) return
    // layout px (prefs/scale.ts): `at` becomes the fixed panel's inline top/left/width
    const r = cssRect(trigger!)
    const vp = cssViewport()
    const w = Math.max(r.width, 220)
    at = {
      top: Math.round(r.bottom + 4),
      left: Math.round(Math.max(8, Math.min(r.left, vp.w - w - 8))),
      width: Math.round(w),
    }
    q = seed
    open = true
    await tick()
    panel?.showPopover?.()
    // the panel grows to its content: keep it inside the viewport (and above the trigger when there is no room below)
    const pr = panel ? cssRect(panel) : null
    if (pr?.width) {
      const left = Math.max(8, Math.min(at.left, vp.w - pr.width - 8))
      const top = pr.bottom > vp.h - 8 && r.top - pr.height - 4 > 8 ? r.top - pr.height - 4 : at.top
      at = { ...at, left: Math.round(left), top: Math.round(top) }
    }
    const i = list.findIndex((o) => o.value === value)
    active = seed ? (total ? 0 : -1) : i
    steered = i >= 0
    input?.focus()
    document.addEventListener('pointerdown', outside, true)
  }
  function close(refocus: boolean) {
    if (!open) return
    if (panel?.matches?.(':popover-open')) panel.hidePopover()
    open = false
    q = ''
    active = -1
    document.removeEventListener('pointerdown', outside, true)
    if (refocus) trigger?.focus()
  }
  function outside(e: PointerEvent) {
    const t = e.target as Node
    if (!panel?.contains(t) && !trigger?.contains(t)) close(false)
  }
  function onTriggerKey(e: KeyboardEvent) {
    if (open) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      void show()
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault()
      void show(e.key)
    }
  }
  $effect(() => () => document.removeEventListener('pointerdown', outside, true))
</script>

{#snippet option(o: RichOption, i: number)}
  {@const on = chosen.includes(o.value)}
  <!-- options are reached through the combobox's aria-activedescendant (APG combobox pattern), not tab stops -->
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_interactive_supports_focus -->
  <div
    id={optId(i)}
    role="option"
    aria-selected={on}
    class={inline
      ? ['chip', 'xs', 'rs-chip', i === active && 'active']
      : ['rs-item', i === active && 'active']}
    data-value={o.value}
    title={inline && on ? `remove ${text(o)}` : o.desc}
    onclick={() => toggle(o.value)}
    onpointermove={() => {
      if (!inline && active !== i) active = i
    }}
  >
    {#if inline}
      <span class="rs-t">{text(o)}</span>{#if o.count != null}<span class="rs-n">{o.count}</span
        >{/if}{#if on}<span class="rs-x" aria-hidden="true">×</span>{/if}
    {:else}
      <span class="rs-main"
        ><span class="rs-t">{text(o)}</span>{#if o.desc}<span class="rs-d">{o.desc}</span>{/if}</span
      >{#if o.count != null}<span class="rs-n">{o.count}</span>{/if}{#if on}<span
          class="rs-tick"
          aria-hidden="true">✓</span
        >{/if}
    {/if}
  </div>
{/snippet}

{#if inline}
  <div class={['rs', 'rs-inline', cls]}>
    {#if filterable}
      <input
        bind:this={input}
        class="in xs rs-q"
        type="text"
        role="combobox"
        aria-label={`filter ${label}`}
        aria-expanded="true"
        aria-controls={`${id}-lb`}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? optId(active) : undefined}
        autocomplete="off"
        spellcheck="false"
        {placeholder}
        value={q}
        {oninput}
        onkeydown={onkey}
      />
    {/if}
    <div
      bind:this={listEl}
      id={`${id}-lb`}
      class={['rs-chips', all && 'all']}
      role="listbox"
      aria-label={label}
      aria-multiselectable="true"
      tabindex={filterable ? undefined : 0}
      aria-activedescendant={!filterable && active >= 0 ? optId(active) : undefined}
      onkeydown={filterable ? undefined : onkey}
    >
      {#each list as o, i (o.value)}{@render option(o, i)}{/each}
      {#if !list.length}<span class="muted rs-empty"
          >{needle && custom?.(needle) != null ? `↵ adds “${q.trim()}”` : 'nothing matches'}</span
        >{/if}
    </div>
    {#if hidden > 0 || (all && !needle && restCount > limit)}
      <button type="button" class="btn ghost xs rs-more" aria-expanded={all} onclick={() => (all = !all)}
        >{all ? 'show fewer' : `show all (${options.length})`}</button
      >
    {/if}
  </div>
{:else}
  <button
    bind:this={trigger}
    type="button"
    class={['in', 'xs', 'rs-trigger', cls]}
    role="combobox"
    aria-label={label}
    aria-haspopup="listbox"
    aria-expanded={open}
    aria-controls={`${id}-panel`}
    onclick={() => (open ? close(true) : void show())}
    onkeydown={onTriggerKey}
    ><span class={['rs-val', !current && 'muted']}>{current || placeholder}</span><span
      class="rs-caret"
      aria-hidden="true">▾</span
    ></button
  >
  {#if open}
    <div
      bind:this={panel}
      id={`${id}-panel`}
      class="rs-panel"
      popover={topLayer ? 'manual' : undefined}
      style:top={`${at.top}px`}
      style:left={`${at.left}px`}
      style:min-width={`${at.width}px`}
    >
      <div class="rs-q-row">
        <span class="prompt" aria-hidden="true">›</span><input
          bind:this={input}
          class="rs-q"
          type="text"
          role="combobox"
          aria-label={`filter ${label}`}
          aria-expanded="true"
          aria-controls={`${id}-lb`}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? optId(active) : undefined}
          autocomplete="off"
          spellcheck="false"
          placeholder="type to filter…"
          value={q}
          {oninput}
          onkeydown={onkey}
        />
      </div>
      <div class="rs-list" id={`${id}-lb`} role="listbox" aria-label={label}>
        {#each groups as g (g.name)}
          {#if g.name}
            <div class="rs-grp" role="group" aria-label={g.name}>
              <div class="px-label rs-h" aria-hidden="true">{g.name}</div>
              {#each g.items as { o, i } (o.value)}{@render option(o, i)}{/each}
            </div>
          {:else}
            {#each g.items as { o, i } (o.value)}{@render option(o, i)}{/each}
          {/if}
        {/each}
        {#if !list.length}<div class="muted rs-empty">nothing matches</div>{/if}
        {#if acts.length}
          <div class="rs-grp rs-acts" role="group" aria-label={actionsLabel}>
            <div class="px-label rs-h" aria-hidden="true">{actionsLabel}</div>
            {#each acts as a, j (a.id)}
              {@const i = list.length + j}
              <!-- svelte-ignore a11y_click_events_have_key_events, a11y_interactive_supports_focus -->
              <div
                id={optId(i)}
                role="option"
                aria-selected="false"
                class={['rs-item', 'rs-act', i === active && 'active']}
                data-action={a.id}
                onclick={() => pick(i)}
                onpointermove={() => (active = i)}
              >
                <span class="rs-main"
                  ><span class="rs-t">{a.label}</span>{#if a.desc}<span class="rs-d">{a.desc}</span
                    >{/if}</span
                >
              </div>
            {/each}
          </div>
        {/if}
      </div>
    </div>
  {/if}
{/if}

<style>
  /* inline: the filter input over a wrapping chip listbox (the old .opt-chips), bounded when "show all" is on */
  .rs-inline {
    display: grid;
    gap: 4px;
    min-width: 0;
  }
  .rs-inline .rs-q {
    width: 100%;
    max-width: 200px;
  }
  .rs-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    align-items: center;
    min-width: 0;
  }
  .rs-chips.all {
    max-height: 132px;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 1px;
  }
  .rs-chips:focus-visible {
    outline: 2px solid var(--live);
    outline-offset: 2px;
    border-radius: var(--radius-s);
  }
  .rs-chip {
    cursor: pointer;
    gap: 4px;
    user-select: none;
  }
  .rs-chip[aria-selected='true'] {
    color: var(--primary-text);
    border-color: color-mix(in srgb, var(--primary) 50%, transparent);
    background: color-mix(in srgb, var(--primary) 10%, transparent);
  }
  .rs-chip.active {
    outline: 2px solid var(--live);
    outline-offset: 1px;
  }
  .rs-chip .rs-n {
    color: var(--muted);
    font-family: var(--font-num);
    font-size: 10.5px;
  }
  .rs-chip .rs-x {
    margin-left: 1px;
  }
  .rs-more {
    justify-self: start;
  }
  .rs-empty {
    font-size: 11.5px;
    padding: 0 2px;
  }

  /* popup: a select-like trigger and the palette-style panel (shell.css › .palette) */
  .rs-trigger {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
    text-align: left;
    max-width: 100%;
  }
  .rs-val {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .rs-caret {
    color: var(--muted);
    font-size: 10px;
  }
  .rs-panel {
    position: fixed;
    inset: auto;
    margin: 0;
    z-index: 80;
    max-width: min(360px, calc(100 * var(--vw) - 16px));
    max-height: min(60 * var(--vh), 420px);
    display: flex;
    flex-direction: column;
    padding: 0;
    color: var(--fg);
    background: var(--ovl-bg, var(--surface));
    border: 1px solid var(--blk-bc, var(--border));
    border-radius: var(--blk-r, var(--radius));
    box-shadow: var(--ovl-shadow, 0 12px 40px rgb(0 0 0 / 0.35));
    overflow: hidden;
  }
  .rs-q-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 7px 10px;
    border-bottom: 1px solid var(--rule);
  }
  .rs-q-row .prompt {
    color: var(--primary-text);
  }
  .rs-q-row .rs-q {
    all: unset;
    flex: 1;
    min-width: 0;
    font-size: 12px;
    color: var(--fg);
  }
  .rs-list {
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 4px;
  }
  .rs-h {
    padding: 8px 8px 3px;
    color: var(--muted);
  }
  .rs-item {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 5px 8px;
    border-radius: var(--radius-s);
    cursor: pointer;
    font-size: 12px;
  }
  .rs-item.active {
    background: color-mix(in srgb, var(--primary) 12%, transparent);
    box-shadow: inset 2px 0 0 var(--primary);
  }
  .rs-item[aria-selected='true'] .rs-t {
    color: var(--primary-text);
  }
  .rs-main {
    display: grid;
    min-width: 0;
    flex: 1;
  }
  .rs-t {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .rs-d {
    color: var(--muted);
    font-size: 11px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .rs-item .rs-n {
    margin-left: auto;
    color: var(--muted);
    font-family: var(--font-num);
    font-size: 11px;
  }
  .rs-tick {
    color: var(--primary-text);
  }
  .rs-acts {
    border-top: 1px solid var(--rule);
    margin-top: 4px;
  }
  .rs-act .rs-t {
    color: var(--primary-text);
  }
  .rs-list .rs-empty {
    padding: 6px 8px;
  }
</style>
