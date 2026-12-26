<!-- styles travel with the component: the modal loads on its first open, and so should its CSS -->
<svelte:options css="injected" />

<script lang="ts">
  // The credits modal. It opens on the story and the two people to follow or zap; the other projects are a page
  // of their own, reached from the maintainer's card. It never scrolls: the projects page takes the size the
  // first page had (or, in one column, the height the dialog is allowed), and each project card steps itself
  // down to its cell: screenshot, name and a line, name only.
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
  let browsing = $state(false)
  // a tab's screenshots are fetched the first time it is shown
  let visited = $state<string[]>([])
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
  async function browse(on: boolean) {
    browsing = on
    if (on) choose(tab)
    await tick()
    dialog.querySelector<HTMLElement>(on ? '[role=tab][aria-selected=true]' : '.more')?.focus()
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
  class:browsing
  aria-labelledby="credits-title"
  onclose={() => {
    zapping = null
    browsing = false
  }}
  onclick={(event) => {
    if (event.target === dialog) close()
  }}
>
  <button class="iconbtn xs dismiss" type="button" aria-label="close" onclick={close}
    ><UiIcon name="x" /></button
  >
  <div class="frame">
    <section class="about" inert={browsing}>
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
    </section>

    {#if zapping && lookup}
      {#key zapping}<Zap who={zapping} {lookup} {relays} back={() => (zapping = null)} />{/key}
    {:else}
      <section class="support" aria-label="follow and zap" inert={browsing}>
        <span class="label">follow and zap</span>
        <div class="people">
          {#each PEOPLE as who (who.id)}
            {@const following = !!network?.follows.includes(who.pubkey)}
            <article class="person">
              <span class="av"><Avatar profile={people[who.pubkey] ?? person(who.pubkey)} size={56} /></span>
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
              {#if who.id === 'sandwich'}
                <button class="more" type="button" onclick={() => browse(true)}
                  >more projects <span aria-hidden="true">→</span></button
                >
              {/if}
            </article>
          {/each}
        </div>
      </section>
    {/if}

    {#if browsing}
      <section class="projects" aria-label="more projects">
        <div class="head">
          <button class="btn xs ghost" type="button" onclick={() => browse(false)}
            ><span aria-hidden="true">←</span> back</button
          >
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
    width: min(900px, 94%);
    /* % of the viewport (a modal dialog is fixed): right under the large-screen zoom without a token */
    min-height: min(480px, 92%);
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
    grid-template-columns: minmax(240px, 340px) minmax(280px, 1fr);
    grid-template-rows: minmax(0, 1fr);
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
    grid-area: 1 / 1;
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

  /* the two people: what the modal is for */
  .support {
    grid-area: 1 / 2;
    container: credits-support / inline-size;
    display: flex;
    flex-direction: column;
    gap: var(--sp-2);
    padding: var(--sp-4);
    min-width: 0;
    min-height: 0;
  }
  .support > .label {
    display: flex;
    align-items: center;
    min-height: 26px;
  }
  .people {
    flex: 1;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-content: center;
    gap: var(--sp-2);
    min-height: 0;
  }
  .person {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    grid-template-areas: 'av who' 'acts acts' 'more more';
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
  .av :global(:is(.avatar-wrap, .avatar-wrap img)) {
    width: 36px !important;
    height: 36px !important;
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
  .more {
    all: unset;
    grid-area: more;
    justify-self: start;
    cursor: pointer;
    font-size: 12px;
    line-height: 16px;
    white-space: nowrap;
    color: var(--primary-text);
  }
  .more:hover {
    text-decoration: underline;
  }
  .more:focus-visible {
    outline: 2px solid var(--live);
    outline-offset: 2px;
  }
  /* room for both side by side: each person becomes a tall card */
  @container credits-support (min-width: 420px) {
    .people {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      align-content: stretch;
    }
    .person {
      grid-template-columns: minmax(0, 1fr);
      /* the last row is kept on both cards, so their buttons line up */
      grid-template-rows: auto auto auto 16px;
      grid-template-areas: 'av' 'who' 'acts' 'more';
      align-content: center;
      justify-items: center;
      gap: 10px;
      padding: var(--sp-4);
      text-align: center;
    }
    .av :global(:is(.avatar-wrap, .avatar-wrap img)) {
      width: 56px !important;
      height: 56px !important;
    }
    .who {
      justify-items: center;
      max-width: 100%;
    }
    .who strong {
      font-size: 15px;
    }
    .acts {
      width: min(220px, 100%);
    }
    .acts .btn {
      height: 30px;
    }
    .more {
      justify-self: center;
    }
  }

  /* projects: a page of their own, over the first one and the same size */
  .projects {
    grid-area: 1 / 1 / -1 / -1;
    display: flex;
    flex-direction: column;
    gap: var(--sp-2);
    padding: var(--sp-4);
    min-width: 0;
    min-height: 0;
  }
  .browsing :is(.about, .support) {
    visibility: hidden;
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
  /* a size container has no height of its own: the first page decides, this region matches it */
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
  @container credits-projects (min-width: 800px) {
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

  /* one column: the first page is as tall as what it says; the projects and the zap step take the height the
     dialog is allowed */
  @media (max-width: 559px) {
    .credits {
      min-height: 0;
    }
    .frame {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto auto;
    }
    .about {
      border-right: 0;
      padding: var(--sp-3);
      gap: var(--sp-2);
    }
    .support {
      grid-area: 2 / 1;
      padding: 0 var(--sp-3) var(--sp-3);
    }
    .support > .label {
      display: none;
    }
    .projects {
      padding: var(--sp-3);
    }
    .credits:is(.browsing, .zapping) {
      height: 92%;
    }
    .browsing :is(.about, .support),
    .zapping .about {
      display: none;
    }
    :is(.browsing, .zapping) .frame {
      grid-template-rows: minmax(0, 1fr);
    }
  }
  @media (max-width: 400px) {
    .head .label {
      display: none;
    }
  }
  @media (max-width: 359px) {
    .who span:not(.warn-text) {
      display: none;
    }
  }
  /* one row per person where the cards are stacked and room is short: a small phone, or any phone on its side */
  @media (max-width: 559px) and (max-height: 759px), (max-height: 540px) {
    @container credits-support (max-width: 419.98px) {
      .person {
        grid-template-columns: auto minmax(0, 1fr) auto;
        grid-template-areas: 'av who acts' '. more more';
        gap: 2px 10px;
        padding: 6px 8px;
      }
      .acts {
        grid-template-columns: auto auto;
      }
      .av :global(:is(.avatar-wrap, .avatar-wrap img)) {
        width: 28px !important;
        height: 28px !important;
      }
    }
  }
  @media (max-height: 540px) {
    .about,
    .support {
      padding: var(--sp-3);
      gap: var(--sp-2);
    }
    @container credits-support (max-width: 419.98px) {
      .who span:not(.warn-text) {
        display: none;
      }
    }
  }
  /* the timeline is the first thing to go when the window is short */
  @media (max-height: 520px), (max-width: 559px) and (max-height: 700px) {
    .timeline {
      display: none;
    }
  }
  /* as the window gets shorter the story keeps fewer of its lines */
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
      -webkit-line-clamp: 6;
      line-clamp: 6;
    }
  }
  @media (max-width: 559px) and (max-height: 420px) {
    .story {
      -webkit-line-clamp: 3;
      line-clamp: 3;
    }
  }
</style>
