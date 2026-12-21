<script lang="ts">
  import { personal } from '../../personal/session.ts'
  import type { Network } from '../../personal/network.ts'
  import {
    listKey,
    newSet,
    PRIVATE,
    RELAYS,
    withRelay,
    withoutRelay,
    type Access,
    type List,
  } from '../../personal/lists.ts'
  import { text, ago } from '../../domain/format.ts'
  import { timeMode } from '../../prefs/modes.svelte.ts'
  import { relayPath } from '../../domain/relay-path.ts'
  import RelayIdent from '../../ui/RelayIdent.svelte'
  import UiIcon from '../../ui/UiIcon.svelte'
  import RelayActions from '../../ui/RelayActions.svelte'
  import AccessPicker from './AccessPicker.svelte'

  let { network }: { network: Network } = $props()
  // ?list= opens one list (the relay lists review links each list here).
  const linked = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('list')
  // svelte-ignore state_referenced_locally
  let key = $state(linked && network.lists.some((l) => l.key === linked) ? linked : listKey(RELAYS))
  let url = $state('')
  let name = $state('')
  let access = $state<Access>('both')
  let message = $state('')
  let error = $state('')
  let draft = $state.raw<List | null>(null)
  let creating = $state(false)
  let deleting = $state(false)
  let dirty = $state(false)
  let busy = $state(false)
  const current = $derived(network.lists.find((l) => l.key === key) ?? network.lists[0]!)
  const list = $derived(draft ?? current)
  const locked = $derived(list.kind === PRIVATE && !list.privateTags)
  const disabled = $derived(!$personal.ready || $personal.readOnly || $personal.saving || busy)

  function select(value: string) {
    key = value
    draft = null
    dirty = deleting = creating = false
    access = 'both'
    error = message = url = name = ''
  }
  function failure(e: unknown) {
    error = e instanceof Error ? e.message : 'could not apply your change'
  }
  function edit(next: List) {
    draft = next
    dirty = true
    error = message = ''
  }

  function create(event: SubmitEvent) {
    event.preventDefault()
    try {
      edit(newSet(name, network.lists))
      creating = false
      name = ''
    } catch (e) {
      failure(e)
    }
  }

  function add(event: SubmitEvent) {
    event.preventDefault()
    try {
      const next = withRelay(list, url, access)
      if (next.entries.length === list.entries.length) throw new Error('already in this list')
      edit(next)
      url = ''
    } catch (e) {
      failure(e)
    }
  }

  async function reveal() {
    busy = true
    error = ''
    try {
      draft = await personal.openPrivate(list)
    } catch {
      error = 'could not unlock private relays. check NIP-44 support in your signer.'
    } finally {
      busy = false
    }
  }

  async function save() {
    busy = true
    error = ''
    try {
      const id = deleting ? listKey(RELAYS) : list.key
      const verb = deleting ? 'deletion request' : 'list'
      const count = await personal.publish(list, deleting)
      select(id)
      message = `${verb} accepted by ${count} ${count === 1 ? 'relay' : 'relays'}`
    } catch (e) {
      failure(e)
    } finally {
      busy = false
    }
  }
</script>

<div class="list-layout">
  <nav class="panel lists" aria-label="relay lists">
    {#each [false, true] as custom}
      <div class="panel-head">
        <h2 class="px-label">{custom ? 'relay sets' : 'standard lists'}</h2>
        {#if custom}<button
            class="btn ghost xs end"
            disabled={disabled || dirty}
            onclick={() => {
              select(key)
              creating = true
            }}
          >
            <UiIcon name="plus" />new set</button
          >{/if}
      </div>
      {#each network.lists.filter((l) => l.custom === custom) as item (item.key)}
        <button
          class="pick"
          disabled={busy || dirty}
          aria-pressed={!creating && list.key === item.key}
          onclick={() => select(item.key)}
        >
          <span class="ellipsis">{text(item.name)}</span><span class="num muted"
            >{item.kind === PRIVATE ? '••' : item.entries.length}</span
          >
        </button>
      {:else}
        <p class="muted">no custom relay sets yet</p>
      {/each}
    {/each}
  </nav>
  <section class="panel editor">
    {#if creating}
      <div class="panel-head"><h2 class="px-h2">new relay set</h2></div>
      <p class="muted">Choose a name for your public NIP-51 relay set. Favorites is already built in.</p>
      <form class="row wrap" onsubmit={create}>
        <input
          aria-label="set name"
          class="in grow"
          placeholder="set name"
          bind:value={name}
          maxlength="80"
        />
        <button class="btn primary" disabled={!name.trim() || disabled}>create draft</button>
        <button type="button" class="btn" onclick={() => select(key)}>cancel</button>
      </form>
    {:else}
      <div class="row wrap heading">
        {#if list.custom && dirty}
          <input
            aria-label="name of relay set"
            maxlength="80"
            class="in grow"
            value={list.name}
            {disabled}
            oninput={(e) => edit({ ...list, name: e.currentTarget.value })}
          />
        {:else}
          <h2 class="px-h2 ellipsis">{text(list.name)}</h2>
        {/if}
        <span class="badge">kind {list.kind}{list.identifier ? ` · ${text(list.identifier, 32)}` : ''}</span>
        {#if list.custom && !dirty && !deleting}
          <button class="btn ghost xs" {disabled} onclick={() => edit({ ...list })}>rename</button>
          <button
            class="btn ghost xs"
            {disabled}
            onclick={() => {
              draft = list
              deleting = true
              message = ''
            }}>delete</button
          >
        {/if}
        <span class="spacer"></span>
        {#if list.event}<span class="muted"
            >updated {ago(list.event.created_at * 1000, Date.now(), timeMode())}</span
          >{/if}
      </div>
      <p class="muted">
        {text(list.description, 260)}. {list.kind === PRIVATE
          ? 'Only you can decrypt this list.'
          : 'Changes are public after you publish.'}
      </p>
      {#if deleting}
        <div class="notice">
          <div>
            <strong>delete this relay set?</strong>
            <p>Relays and other clients may retain copies after a deletion request.</p>
            <div class="row">
              <button class="btn" disabled={busy} onclick={() => select(key)}>cancel</button>
              <button class="btn primary" {disabled} onclick={save}>publish deletion request</button>
            </div>
          </div>
        </div>
      {:else if locked}
        <button class="btn" {disabled} onclick={reveal}>unlock with NIP-44</button>
      {:else}
        {#if !$personal.readOnly}
          <form class="row wrap" onsubmit={add}>
            <input
              class="in grow"
              aria-label="relay URL"
              placeholder="wss://relay.example"
              spellcheck="false"
              autocomplete="off"
              bind:value={url}
              maxlength="512"
              {disabled}
            />
            {#if list.kind === RELAYS}
              <AccessPicker value={access} change={(v) => (access = v)} {disabled} />
            {/if}
            <button class="btn" disabled={disabled || !url.trim()}><UiIcon name="plus" />add relay</button>
          </form>
        {/if}
        {#if list.kind === 10050 && list.entries.length > 3}<p class="warn-text">
            For reliable delivery, keep your inbox to 1–3 relays.
          </p>{/if}
        <div class="members">
          {#each list.entries as entry (entry.url)}
            <div class="row member" data-act-row>
              <RelayIdent url={entry.url} />
              {#if list.kind === PRIVATE}
                <code class="grow">{entry.url}</code>
              {:else}
                <a class="grow" href={relayPath(entry.url)}>{entry.url}</a>
                <RelayActions url={entry.url} />
              {/if}
              {#if list.kind === RELAYS}
                <AccessPicker
                  label={`access for ${entry.url}`}
                  value={entry.access}
                  {disabled}
                  change={(v) => edit(withRelay(list, entry.url, v))}
                />
              {/if}
              {#if !$personal.readOnly}
                <button
                  class="iconbtn xs"
                  aria-label={`remove ${entry.url}`}
                  title="remove from this list"
                  {disabled}
                  onclick={() => edit(withoutRelay(list, entry.url))}><UiIcon name="x" /></button
                >
              {/if}
            </div>
          {:else}
            <div class="empty">
              {$personal.syncing && !$personal.ready ? 'loading lists…' : 'no relays in this list yet'}
            </div>
          {/each}
        </div>
        <div class="row wrap footer">
          <span class="muted">{list.entries.length} {list.entries.length === 1 ? 'relay' : 'relays'}</span>
          {#if dirty}<span class="badge warn">unpublished changes</span>{/if}
          <span class="spacer"></span>
          {#if dirty}
            <button class="btn ghost" disabled={busy} onclick={() => select(key)}>discard</button>
            <button class="btn primary" {disabled} onclick={save}
              >{busy ? 'publishing…' : 'publish changes'}</button
            >
          {:else if list.kind === PRIVATE}
            <button class="btn" onclick={() => select(key)}>lock</button>
          {:else}
            <a class="btn" href="/relays/">browse relays →</a>
          {/if}
        </div>
      {/if}
    {/if}
    {#if error}<p class="warn-text" role="alert">{error}</p>{/if}
    {#if message}<p class="ok-text" role="status">{message}</p>{/if}
  </section>
</div>

<style>
  .list-layout {
    display: grid;
    grid-template-columns: minmax(220px, 260px) minmax(0, 1fr);
    gap: var(--sp-3);
    align-items: start;
  }
  .lists {
    display: grid;
    gap: 2px;
  }
  .lists > * {
    min-width: 0;
  }
  .lists .panel-head:not(:first-child) {
    margin-top: 14px;
    padding-top: 12px;
    border-top: 1px solid var(--border);
  }
  .pick {
    cursor: pointer;
    display: flex;
    gap: 10px;
    justify-content: space-between;
    align-items: center;
    padding: 6px 9px;
    border: 0;
    border-radius: var(--radius-s);
    background: none;
    font: inherit;
    color: var(--fg);
  }
  .pick:hover {
    background: var(--surface-2);
  }
  .pick[aria-pressed='true'] {
    color: var(--primary-text);
    background: color-mix(in srgb, var(--primary) 10%, transparent);
    box-shadow: inset 2px 0 var(--primary);
  }
  .heading .muted,
  p {
    font-size: 12px;
  }
  p {
    margin: 8px 0 14px;
    overflow-wrap: anywhere;
  }
  .editor {
    padding: var(--sp-4);
  }
  .members {
    margin-block: var(--sp-4);
  }
  .member {
    padding: 6px 0;
    border-bottom: 1px solid var(--rule);
  }
  .member .grow {
    overflow-wrap: anywhere;
    font: 12px var(--font-data);
    text-decoration: none;
    color: var(--fg);
  }
  .member a.grow:hover {
    color: var(--primary-text);
  }
  .footer {
    margin-top: 16px;
  }
  form .in {
    min-width: 140px;
  }
  button:disabled {
    cursor: default;
  }
  @media (max-width: 760px) {
    .list-layout {
      grid-template-columns: minmax(0, 1fr);
    }
    .lists {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .lists :is(.panel-head, p) {
      grid-column: 1/-1;
      margin-bottom: 2px;
    }
    .lists .panel-head:not(:first-child) {
      margin-top: 6px;
      padding-top: 6px;
    }
    .member {
      flex-wrap: wrap;
    }
    .member .grow {
      min-width: calc(100% - 58px);
    }
    .member :global(.seg-ctl) {
      margin-left: 22px;
    }
  }
</style>
