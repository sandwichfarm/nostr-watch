<!-- styles travel with the component: the modal loads on its first open, and so should its CSS -->
<svelte:options css="injected" />

<script lang="ts">
  // The credits modal. It never scrolls: on wide screens the story column sets the height and the projects match
  // it; on narrow ones the dialog takes the height it is allowed and the projects take what the story leaves.
  // Each project card then steps itself down to its cell: screenshot, name and a line, name only.
  import { onMount, tick } from 'svelte'
  import { personal } from '../../personal/session.ts'
  import { person, type Person } from '../../personal/network.ts'
  import Avatar from '../personal/Avatar.svelte'
  import UiIcon from '../../ui/UiIcon.svelte'
  import Zap from './Zap.svelte'
  import { PEOPLE, TABS, TIMELINE, type Credit } from './data.ts'
  import { creditProfiles, type CreditLookup } from './profiles.ts'

  let { relays, lookup: given }: { relays: string[]; lookup?: CreditLookup } = $props()
  let dialog: HTMLDialogElement
  let tab = $state(TABS[0]!.id)
  // a tab's screenshots are fetched the first time it is shown
  let visited = $state([TABS[0]!.id])
  let zapping = $state.raw<Credit | null>(null)
  let people = $state.raw<Record<string, Person>>({})
  let pending = $state('')
  let errors = $state.raw<Record<string, string>>({})
  let lookup: CreditLookup | undefined

  const network = $derived($personal.network)
  const me = $derived(network?.profile.pubkey ?? '')

  export function show() {
    if (dialog.open) return
    dialog.showModal()
    lookup ??= given ?? creditProfiles(relays)
    for (const who of PEOPLE)
      void lookup(who.pubkey).then((profile) => (people = { ...people, [who.pubkey]: profile.person }))
  }
  function close() {
    if (dialog.open) dialog.close()
  }
  function choose(id: string) {
    tab = id
    if (!visited.includes(id)) visited = [...visited, id]
  }
  async function keys(event: KeyboardEvent) {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    event.preventDefault()
    const at = TABS.findIndex((t) => t.id === tab)
    choose(TABS[(at + step + TABS.length) % TABS.length]!.id)
    await tick()
    dialog.querySelector<HTMLElement>('[role=tab][aria-selected=true]')?.focus()
  }
  async function follow(who: Credit) {
    if (pending) return
    pending = who.pubkey
    errors = { ...errors, [who.pubkey]: '' }
    try {
      await personal.follow(who.pubkey)
    } catch (e) {
      errors = { ...errors, [who.pubkey]: e instanceof Error ? e.message : 'could not follow. try again.' }
    } finally {
      pending = ''
    }
  }
  onMount(() => {
    document.addEventListener('astro:before-swap', close)
    return () => document.removeEventListener('astro:before-swap', close)
  })
</script>

<dialog
  bind:this={dialog}
  class="credits"
  class:zapping={!!zapping}
  aria-labelledby="credits-title"
  onclose={() => (zapping = null)}
  onclick={(event) => {
    if (event.target === dialog) close()
  }}
>
  <button class="iconbtn xs dismiss" type="button" aria-label="close" onclick={close}
    ><UiIcon name="x" /></button
  >
  <div class="frame">
    <section class="about">
      <header>
        <img src="/favicon.svg" alt="" width="28" height="28" />
        <div>
          <h2 id="credits-title">nostr.watch</h2>
          <p>watching relays since 2022</p>
        </div>
      </header>
      <p class="story">
        nostr.watch was born in October 2022, growing out of rsbondi’s nostr-relay-registry. It measures what
        relays actually do and publishes the results on nostr itself through NIP-66, so anyone can read them
        or run a monitor of their own. Free and open source, built by sandwich.
      </p>
      <ol class="timeline">
        {#each TIMELINE as [year, what] (year)}<li><b>{year}</b><span>{what}</span></li>{/each}
      </ol>
      <div class="people">
        {#each PEOPLE as who (who.id)}
          {@const following = !!network?.follows.includes(who.pubkey)}
          <article class="person">
            <span class="av"><Avatar profile={people[who.pubkey] ?? person(who.pubkey)} size={36} /></span>
            <div class="who">
              <strong>{who.name}</strong>
              {#if errors[who.pubkey]}
                <span class="warn-text" role="alert" title={errors[who.pubkey]}>{errors[who.pubkey]}</span>
              {:else}<span>{who.line}</span>{/if}
            </div>
            <div class="acts">
              {#if !network}
                <button class="btn sm primary" type="button" data-sign-in aria-label={`Follow ${who.name}`}
                  >Follow</button
                >
              {:else if me === who.pubkey}
                <button class="btn sm" type="button" disabled>That’s you</button>
              {:else if following}
                <button class="btn sm" type="button" disabled aria-label={`Following ${who.name}`}
                  >Following <span aria-hidden="true">✓</span></button
                >
              {:else}
                <button
                  class="btn sm primary"
                  type="button"
                  aria-label={`Follow ${who.name}`}
                  disabled={!!pending || !$personal.ready || $personal.readOnly}
                  title={$personal.readOnly
                    ? 'this account is read only'
                    : $personal.ready
                      ? undefined
                      : 'your account is still syncing'}
                  onclick={() => follow(who)}>{pending === who.pubkey ? 'Following…' : 'Follow'}</button
                >
              {/if}
              <button
                class="btn sm"
                type="button"
                aria-label={`Zap ${who.name}`}
                onclick={() => (zapping = who)}><span aria-hidden="true">⚡</span> Zap</button
              >
            </div>
          </article>
        {/each}
      </div>
    </section>

    {#if zapping && lookup}
      {#key zapping}<Zap who={zapping} {lookup} {relays} back={() => (zapping = null)} />{/key}
    {:else}
      <section class="projects" aria-label="more projects">
        <div class="head">
          <span class="label">more projects</span>
          <!-- svelte-ignore a11y_interactive_supports_focus -->
          <div class="tablist" role="tablist" aria-label="project kinds" onkeydown={keys}>
            {#each TABS as t (t.id)}
              <button
                type="button"
                role="tab"
                id={`credits-tab-${t.id}`}
                aria-controls={`credits-panel-${t.id}`}
                aria-selected={tab === t.id}
                tabindex={tab === t.id ? 0 : -1}
                onclick={() => choose(t.id)}>{t.id}</button
              >
            {/each}
          </div>
        </div>
        <div class="panels">
          <!-- every list shares one cell, so changing tabs never changes the modal's height -->
          <div class="stack">
            {#each TABS as t (t.id)}
              <div
                class="grid"
                role="tabpanel"
                id={`credits-panel-${t.id}`}
                aria-labelledby={`credits-tab-${t.id}`}
                data-n={t.projects.length}
                data-active={tab === t.id ? '' : undefined}
                inert={tab !== t.id}
              >
                {#each t.projects as p (p.id)}
                  <a class="proj" href={p.href} target="_blank" rel="noopener noreferrer">
                    <span class="inner">
                      <span class="shot"
                        >{#if visited.includes(t.id)}<img
                            src={`/credits/${p.id}.webp`}
                            alt=""
                            width="480"
                            height="320"
                            decoding="async"
                          />{/if}</span
                      >
                      <span class="meta"><strong>{p.name}</strong><span class="line">{p.line}</span></span>
                    </span>
                  </a>
                {/each}
              </div>
            {/each}
          </div>
        </div>
      </section>
    {/if}
  </div>
</dialog>

<style>
  .credits {
    position: fixed;
    inset: 0;
    margin: auto;
    padding: 0;
    width: min(1080px, 94%);
    /* % of the viewport (a modal dialog is fixed): right under the large-screen zoom without a token */
    min-height: min(560px, 92%);
    max-height: 92%;
    overflow: hidden;
    background: var(--surface);
    color: var(--fg);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    box-shadow: 0 18px 52px #0004;
  }
  .credits[open] {
    display: grid;
  }
  .credits::backdrop {
    background: var(--overlay);
    backdrop-filter: blur(3px);
  }
  .dismiss {
    position: absolute;
    top: 8px;
    right: 8px;
    z-index: 2;
  }
  .frame {
    display: grid;
    grid-template-columns: minmax(270px, 340px) minmax(0, 1fr);
    min-height: 0;
  }
  .label {
    font: var(--fs-label) / var(--lh-label) var(--font-label);
    letter-spacing: var(--track-label);
    text-transform: uppercase;
    color: var(--muted);
  }

  /* story */
  .about {
    display: flex;
    flex-direction: column;
    gap: var(--sp-3);
    padding: var(--sp-4);
    min-width: 0;
    min-height: 0;
    border-right: 1px solid var(--rule);
  }
  .about header {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .about h2 {
    margin: 0;
    font: var(--w-display) var(--fs-h1) / var(--lh-h1) var(--font-display);
    letter-spacing: var(--track-display);
  }
  .about header p {
    margin: 0;
    font-size: 12px;
    color: var(--muted);
  }
  .story {
    margin: 0;
    font-size: 13px;
    line-height: 19px;
    color: color-mix(in srgb, var(--fg) 82%, var(--muted));
  }
  .timeline {
    display: grid;
    gap: 5px;
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: 12px;
    line-height: 16px;
    color: var(--muted);
  }
  .timeline li {
    display: grid;
    grid-template-columns: 34px minmax(0, 1fr);
    gap: 8px;
  }
  .timeline b {
    font: 500 11.5px / 16px var(--font-num);
    color: var(--primary-text);
  }
  .people {
    display: grid;
    gap: var(--sp-2);
    margin-top: auto;
  }
  .person {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    grid-template-areas: 'av who' 'acts acts';
    align-items: center;
    gap: 8px 10px;
    padding: 10px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--bg);
  }
  .av {
    grid-area: av;
    display: grid;
  }
  .who {
    grid-area: who;
    display: grid;
    min-width: 0;
  }
  .who span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    color: var(--muted);
  }
  .who span.warn-text {
    color: var(--warn-text);
  }
  .acts {
    grid-area: acts;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
  }
  .acts .btn {
    justify-content: center;
  }
  .acts .btn:disabled {
    color: var(--muted);
    cursor: default;
    border-color: var(--border);
    background: var(--surface);
  }

  /* projects */
  .projects {
    display: flex;
    flex-direction: column;
    gap: var(--sp-2);
    padding: var(--sp-4);
    min-width: 0;
    min-height: 0;
  }
  .head {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    padding-right: 26px;
    min-height: 26px;
  }
  .tablist {
    display: flex;
    gap: 2px;
    margin-left: auto;
  }
  [role='tab'] {
    all: unset;
    cursor: pointer;
    padding: 3px 10px;
    font-size: 12.5px;
    color: var(--muted);
    border-bottom: 2px solid transparent;
  }
  [role='tab']:hover {
    color: var(--fg);
  }
  [role='tab'][aria-selected='true'] {
    color: var(--primary-text);
    border-bottom-color: var(--primary);
  }
  [role='tab']:focus-visible {
    outline: 2px solid var(--live);
    outline-offset: 2px;
  }
  /* a size container has no height of its own: the story column decides, this region matches it */
  .panels {
    flex: 1;
    min-height: 0;
    container: credits-projects / size;
  }
  .stack {
    display: grid;
    height: 100%;
  }
  .grid {
    --c: 2;
    grid-area: 1 / 1;
    display: grid;
    grid-template-columns: repeat(var(--c), minmax(0, 1fr));
    grid-auto-rows: minmax(0, 1fr);
    gap: 6px;
    min-height: 0;
    visibility: hidden;
  }
  .grid[data-active] {
    visibility: visible;
  }
  .proj {
    container-type: size;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--bg);
    color: var(--fg);
    text-decoration: none;
  }
  .proj:hover {
    border-color: color-mix(in srgb, var(--primary) 50%, var(--border));
  }
  .inner {
    display: flex;
    flex-direction: column;
    height: 100%;
  }
  .shot {
    display: none;
    flex: 1;
    min-height: 0;
    overflow: hidden;
    border-bottom: 1px solid var(--rule);
  }
  .shot img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: top;
  }
  .meta {
    flex: 1;
    display: grid;
    align-content: center;
    padding: 0 8px;
    min-width: 0;
    min-height: 0;
  }
  .meta strong,
  .line {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .meta strong {
    font: 500 12.5px / 16px var(--font-num);
  }
  .line {
    display: none;
    font-size: 11.5px;
    line-height: 15px;
    color: var(--muted);
  }
  /* columns follow the region's width; short lists use fewer so their cards stay landscape */
  @container credits-projects (min-width: 520px) {
    .grid {
      --c: 3;
    }
    .grid:is([data-n='3'], [data-n='4']) {
      --c: 2;
    }
  }
  @container credits-projects (min-width: 900px) {
    .grid {
      --c: 4;
    }
    .grid:is([data-n='5'], [data-n='6']) {
      --c: 3;
    }
  }
  /* each card steps itself down to the room its cell has */
  @container (min-height: 40px) {
    .line {
      display: block;
    }
  }
  @container (min-height: 96px) {
    .shot {
      display: block;
    }
    .meta {
      flex: none;
      padding: 6px 8px;
    }
  }

  /* one column: the dialog takes the height it is allowed, the projects take what the story leaves */
  @media (max-width: 559px) {
    .credits {
      height: 92%;
    }
    .frame {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto minmax(0, 1fr);
    }
    .about {
      border-right: 0;
      border-bottom: 1px solid var(--rule);
      padding: var(--sp-3);
      gap: var(--sp-2);
    }
    .projects {
      padding: var(--sp-3);
    }
    .people {
      margin-top: 0;
    }
    .timeline {
      display: none;
    }
    .person {
      grid-template-columns: auto minmax(0, 1fr) auto;
      grid-template-areas: 'av who acts';
      padding: 6px 8px;
    }
    .acts {
      grid-template-columns: auto auto;
    }
    .av :global(:is(.avatar-wrap, .avatar-wrap img)) {
      width: 28px !important;
      height: 28px !important;
    }
    /* the zap step takes the whole dialog */
    .zapping .about {
      display: none;
    }
    .zapping .frame {
      grid-template-rows: minmax(0, 1fr);
    }
  }
  /* two narrow columns: the tabs need the whole row */
  @media (min-width: 560px) and (max-width: 719px) {
    .head .label {
      display: none;
    }
    .tablist {
      margin-left: 0;
    }
  }
  @media (max-width: 400px) {
    .who span:not(.warn-text),
    .head .label {
      display: none;
    }
    .tablist {
      margin-left: 0;
    }
  }
  /* the timeline is the first thing to go when the window is short */
  @media (max-height: 700px) {
    .timeline {
      display: none;
    }
  }
  /* shorter (a phone on its side): keep both columns, one row per person */
  @media (max-height: 540px) {
    .about {
      padding: var(--sp-3);
      gap: var(--sp-2);
    }
    .person {
      grid-template-columns: auto minmax(0, 1fr) auto;
      grid-template-areas: 'av who acts';
      padding: 6px 8px;
    }
    .acts {
      grid-template-columns: auto auto;
    }
    .av :global(:is(.avatar-wrap, .avatar-wrap img)) {
      width: 28px !important;
      height: 28px !important;
    }
    .who span:not(.warn-text) {
      display: none;
    }
  }
  /* as the window gets shorter the story keeps fewer of its lines: sooner in one column, where the projects
     sit below it, than in two */
  @media (max-height: 540px) {
    .story {
      display: -webkit-box;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
  }
  @media (max-height: 420px) {
    .story {
      -webkit-line-clamp: 8;
      line-clamp: 8;
    }
  }
  @media (max-height: 360px) {
    .story {
      -webkit-line-clamp: 5;
      line-clamp: 5;
    }
  }
  @media (max-width: 559px) and (max-height: 540px) {
    .story {
      -webkit-line-clamp: 5;
      line-clamp: 5;
    }
  }
  @media (max-width: 559px) and (max-height: 420px) {
    .story {
      -webkit-line-clamp: 2;
      line-clamp: 2;
    }
  }
</style>
