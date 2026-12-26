<script lang="ts">
  // The search results, for an input that is already on the page: the header's, where the list drops below it, and
  // the search dialog's on narrow screens. The input keeps the focus; arrows move through the list and Enter opens
  // the row, as in a combobox.
  import SectionGlyph from '../../ui/SectionGlyph.svelte'
  import type { Results, Search } from '../../search/engine.ts'
  import { FILTERS, SCOPES, isEmpty, type Kind } from '../../search/query.ts'

  let {
    input,
    load,
    modal = false,
    onclose,
  }: {
    input: HTMLInputElement
    load: () => Promise<Search>
    /** inside the dialog: shown whenever the dialog is */
    modal?: boolean
    onclose?: () => void
  } = $props()

  const uid = $props.id()
  const SECTION = { relay: 'relays', operator: 'operators', software: 'software' } as const

  let q = $state('')
  let search = $state.raw<Search | null>(null)
  let open = $state(false)
  let active = $state(0)
  let list = $state<HTMLElement>()

  const results: Results | null = $derived(search ? search(q) : null)
  const help = $derived(!!results && isEmpty(results.query))
  /** what the visitor may type before a term, as rows that write it for them */
  const modifiers = [
    ...SCOPES.map((s) => ({
      kind: s.kind as Kind | null,
      name: s.names[0]!,
      short: s.names.slice(1),
      about: s.about,
      example: s.kind === 'operator' ? 'strfry' : '',
    })),
    ...FILTERS.map((f) => ({
      kind: null,
      name: f.names[0]!,
      short: f.names.slice(1),
      about: f.about,
      example: f.example,
    })),
  ]
  /** every row the arrows can reach, in order */
  const ids = $derived(
    !results
      ? []
      : help
        ? modifiers.map((m) => `${uid}-m-${m.name}`)
        : results.groups.flatMap((g, n) => [
            ...g.hits.map((h) => `${uid}-${n}-${h.id}`),
            ...(g.more ? [`${uid}-${n}-${g.more.id}`] : []),
          ]),
  )
  const shown = $derived((open || modal) && !!results)
  const activeId = $derived(ids[Math.min(active, ids.length - 1)])

  function ensure() {
    if (search) return
    void load()
      .then((s) => (search = s))
      .catch(() => {}) // the form still submits to the relays table
  }
  function close() {
    open = false
    onclose?.()
  }
  function done() {
    input.value = ''
    q = ''
    active = 0
    close()
    if (!modal) input.blur()
  }
  function write(prefix: string) {
    input.value = prefix
    q = prefix
    active = 0
    input.focus()
  }

  $effect(() => {
    const onInput = () => {
      q = input.value
      active = 0
      open = true
      ensure()
    }
    const onFocus = () => {
      open = true
      ensure()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return
      if (e.key === 'Escape') {
        // answered here: a search field would otherwise spend the first Escape on clearing itself
        if (modal || open) {
          e.preventDefault()
          close()
        }
        return
      }
      if (!shown) {
        if (e.key === 'ArrowDown') open = true
        return
      }
      const n = ids.length
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        if (n) active = (Math.min(active, n - 1) + (e.key === 'ArrowDown' ? 1 : n - 1)) % n
      } else if (e.key === 'Enter') {
        // the list answers Enter; with nothing to open, nothing happens (a scoped query isn't a table filter)
        e.preventDefault()
        if (activeId) document.getElementById(activeId)?.click()
      }
    }
    const onOut = (e: FocusEvent) => {
      const to = e.relatedTarget as Node | null
      if (!modal && !(to && input.form?.contains(to))) open = false
    }
    q = input.value // typed before the list arrived
    input.addEventListener('input', onInput)
    input.addEventListener('focus', onFocus)
    input.addEventListener('keydown', onKey)
    input.addEventListener('blur', onOut)
    if (document.activeElement === input) onFocus()
    return () => {
      input.removeEventListener('input', onInput)
      input.removeEventListener('focus', onFocus)
      input.removeEventListener('keydown', onKey)
      input.removeEventListener('blur', onOut)
    }
  })

  // the input is the combobox; the list is its popup
  $effect(() => {
    input.setAttribute('role', 'combobox')
    input.setAttribute('aria-autocomplete', 'list')
    input.setAttribute('aria-controls', `${uid}-list`)
    input.setAttribute('aria-expanded', String(shown))
    if (shown && activeId) input.setAttribute('aria-activedescendant', activeId)
    else input.removeAttribute('aria-activedescendant')
  })
  $effect(() => {
    if (shown && activeId && list)
      list.querySelector(`[id="${activeId}"]`)?.scrollIntoView?.({ block: 'nearest' })
  })
</script>

{#if shown && results}
  <!-- pressing a row must not take the focus from the input first, or the list would close under the press -->
  <div
    class={['sr', modal ? 'in-dialog' : 'floating']}
    onmousedown={(e) => e.preventDefault()}
    role="presentation"
  >
    <div class="sr-list" id="{uid}-list" role="listbox" aria-label="search results" bind:this={list}>
      {#if help}
        <div class="sr-grp" role="group" aria-labelledby="{uid}-gh">
          <div class="sr-head" id="{uid}-gh"><span>narrow a search</span></div>
          {#each modifiers as m (m.name)}
            {@const id = `${uid}-m-${m.name}`}
            <button
              type="button"
              class="sr-row"
              {id}
              role="option"
              aria-selected={id === activeId}
              tabindex="-1"
              onmousemove={() => (active = ids.indexOf(id))}
              onclick={() => write(m.kind ? `${m.name}: ` : `${m.name}:`)}
            >
              <span class="sr-ico">
                {#if m.kind}<SectionGlyph section={SECTION[m.kind]} />{:else}<span class="sr-flt">:</span
                  >{/if}
              </span>
              <span class="sr-main">
                <span class="sr-title"
                  ><code>{m.name}:</code>{#if m.example}&nbsp;{m.example}{/if}</span
                >
                <span class="sr-sub">{m.about}</span>
              </span>
              <span class="sr-meta"
                >{#each m.short as s (s)}<code>{s}:</code>{/each}</span
              >
            </button>
          {/each}
        </div>
      {:else}
        {#each results.groups as g, n (n)}
          <div class="sr-grp" role="group" aria-labelledby="{uid}-g{n}">
            <div class="sr-head" id="{uid}-g{n}">
              <span>{g.label}</span>
              {#if g.total > 1}<span class="sr-n">{g.total}</span>{/if}
            </div>
            {#each g.hits as h (h.id)}
              {@const id = `${uid}-${n}-${h.id}`}
              <a
                class="sr-row"
                data-kind={h.kind}
                {id}
                href={h.href}
                role="option"
                aria-selected={id === activeId}
                tabindex="-1"
                onmousemove={() => (active = ids.indexOf(id))}
                onclick={done}
              >
                <span class="sr-ico"><SectionGlyph section={SECTION[h.kind]} /></span>
                <span class="sr-main">
                  <span class="sr-title">{h.title}</span>
                  {#if h.sub}<span class="sr-sub">{h.sub}</span>{/if}
                </span>
                {#if h.meta}<span class="sr-meta">{h.meta}</span>{/if}
                {#if h.state}<span class="sr-state {h.state}" title={h.state}></span>{/if}
                <span class="sr-kind">{h.kind}</span>
              </a>
            {/each}
            {#if g.more}
              {@const id = `${uid}-${n}-${g.more.id}`}
              <a
                class="sr-row sr-more"
                {id}
                href={g.more.href}
                role="option"
                aria-selected={id === activeId}
                tabindex="-1"
                onmousemove={() => (active = ids.indexOf(id))}
                onclick={done}
              >
                <span class="sr-ico">→</span>
                <span class="sr-main"><span class="sr-title">{g.more.label}</span></span>
              </a>
            {/if}
          </div>
        {:else}
          <p class="sr-none">nothing matches <b>{q.trim()}</b></p>
        {/each}
      {/if}
    </div>
    <footer class="sr-foot">
      <span><kbd>↑</kbd><kbd>↓</kbd> move</span>
      <span><kbd>↵</kbd> open</span>
      <span><kbd>esc</kbd> close</span>
      {#if !help}<span class="sr-tip"><code>r:</code> <code>o:</code> <code>s:</code> narrow</span>{/if}
    </footer>
  </div>
{/if}

<style>
  .sr {
    display: flex;
    flex-direction: column;
    min-height: 0;
    font-size: 12.5px;
    text-align: left;
    cursor: default;
  }
  .sr.floating {
    position: absolute;
    z-index: 60;
    top: calc(100% + 6px);
    right: 0;
    width: min(520px, calc(100 * var(--vw) - 24px));
    max-height: calc(100 * var(--vh) - var(--header-h) - var(--status-h) - 24px);
    background: var(--ovl-bg, var(--surface));
    border: 1px solid var(--blk-bc, var(--border));
    border-radius: var(--blk-r, 10px);
    box-shadow: var(--ovl-shadow, 0 20px 60px rgb(0 0 0 / 0.4));
    overflow: hidden;
  }
  .sr-list {
    flex: 1 1 auto;
    min-height: 0;
    overflow: auto;
    overscroll-behavior: contain;
    padding: 4px 6px 6px;
  }
  .sr.floating .sr-list {
    max-height: min(60 * var(--vh), 520px);
  }
  .sr-head {
    display: flex;
    align-items: baseline;
    gap: 8px;
    padding: 10px 8px 4px;
    font-family: var(--font-label);
    font-size: var(--fs-label);
    letter-spacing: var(--track-label);
    text-transform: uppercase;
    color: var(--muted);
  }
  .sr-n {
    color: var(--faint);
  }
  .sr-row {
    all: unset;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-height: 30px;
    padding: 4px 8px;
    border-radius: var(--radius-s);
    color: var(--fg);
    cursor: pointer;
  }
  .sr-row[aria-selected='true'] {
    background: color-mix(in srgb, var(--primary) 12%, transparent);
    box-shadow: inset 2px 0 0 var(--primary);
  }
  /* the kind of a row: its section's glyph in front, and its name at the end */
  .sr-ico {
    flex: none;
    display: inline-grid;
    place-items: center;
    width: 18px;
    height: 18px;
    color: var(--muted);
  }
  .sr-flt {
    font-family: var(--font-num);
    font-weight: 700;
  }
  .sr-main {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    align-items: baseline;
    gap: 8px;
  }
  .sr-title {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .sr-row[data-kind='relay'] .sr-title {
    font-family: var(--font-num);
  }
  .sr-sub,
  .sr-meta {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--muted);
    font-size: 11.5px;
  }
  .sr-sub {
    flex: 1 1 0;
    min-width: 0;
  }
  .sr-meta {
    flex: 0 1 auto;
    max-width: 40%;
  }
  .sr-meta code + code {
    margin-left: 6px;
  }
  .sr-kind {
    flex: none;
    width: 58px;
    padding: 1px 0;
    border: 1px solid var(--border);
    border-radius: var(--radius-s);
    font-family: var(--font-label);
    font-size: 9.5px;
    letter-spacing: var(--track-label);
    text-transform: uppercase;
    text-align: center;
    color: var(--muted);
  }
  .sr-row[data-kind='operator'] .sr-kind {
    color: var(--live-text, var(--live));
    border-color: color-mix(in srgb, var(--live) 40%, transparent);
  }
  .sr-row[data-kind='software'] .sr-kind {
    color: var(--warn-text, var(--warn));
    border-color: color-mix(in srgb, var(--warn) 40%, transparent);
  }
  .sr-row[data-kind='relay'] .sr-kind {
    color: var(--primary-text, var(--primary));
    border-color: color-mix(in srgb, var(--primary) 40%, transparent);
  }
  .sr-state {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--faint);
  }
  .sr-state.online {
    background: var(--primary);
  }
  .sr-state.stale {
    background: var(--warn);
  }
  .sr-more .sr-title,
  .sr-more .sr-ico {
    color: var(--muted);
  }
  .sr-more[aria-selected='true'] .sr-title {
    color: var(--fg);
  }
  .sr code {
    color: var(--primary-text, var(--primary));
    font-size: 12px;
  }
  .sr-meta code {
    color: var(--muted);
  }
  .sr-none {
    margin: 0;
    padding: 18px 10px;
    color: var(--muted);
  }
  .sr-none b {
    color: var(--fg);
    font-weight: 600;
  }
  .sr-foot {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    gap: 4px 14px;
    padding: 7px 14px;
    border-top: 1px solid var(--rule);
    color: var(--muted);
    font-size: 11.5px;
  }
  .sr-foot kbd {
    margin-right: 3px;
  }
  .sr-tip {
    margin-left: auto;
  }
  @media (max-width: 559px) {
    .sr-kind,
    .sr-tip {
      display: none;
    }
    .sr-main {
      flex-direction: column;
      align-items: stretch;
      gap: 0;
    }
    .sr-sub {
      flex: none;
    }
  }
</style>
