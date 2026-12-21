<script lang="ts">
  import { personal } from '../../personal/session.ts'
  import {
    FAVORITES,
    PRIVATE,
    RELAYS,
    SET,
    listKey,
    newSet,
    withRelay,
    withRelays,
    withoutRelay,
    type Access,
  } from '../../personal/lists.ts'
  import { text } from '../../domain/format.ts'
  import AccessPicker from './AccessPicker.svelte'
  import type { ListAction } from './list-action.ts'

  let { action, close }: { action: ListAction; close: () => void } = $props()
  const url = $derived(action.urls[0] ?? '')
  const addOnly = $derived(action.bulk || action.favorites)
  const addresses = $derived(new Set(action.urls))
  let expanded = $state(false)
  let choice = $state<string>()
  const key = $derived(choice ?? (action.write ? listKey(RELAYS) : listKey(SET, FAVORITES)))
  let name = $state('')
  let selectedAccess = $state<Access>()
  let message = $state('')
  let error = $state('')
  let busy = $state(false)
  const lists = $derived($personal.network?.lists ?? [])
  const list = $derived(lists.find((l) => l.key === key))
  const included = $derived(!addOnly ? list?.entries.find((e) => e.url === url) : undefined)
  const saved = $derived(list?.entries.filter((e) => addresses.has(e.url)).length ?? 0)
  const alreadySaved = $derived(addOnly && saved === addresses.size)
  // Upgrading a read relay to a write destination retains the user's existing read access.
  const access = $derived(
    selectedAccess ??
      (action.write && list?.kind === RELAYS
        ? included?.access === 'read'
          ? 'both'
          : 'write'
        : (included?.access ?? 'both')),
  )
  const changing = $derived(included && list?.kind === RELAYS && included.access !== access)
  function select(value: string) {
    choice = value
    selectedAccess = undefined
    error = ''
  }
  async function publish() {
    busy = true
    error = ''
    try {
      const selected = list ?? newSet(name, lists)
      const draft = selected.kind === PRIVATE ? await personal.openPrivate(selected) : selected
      const verb = changing ? 'updated' : included ? 'removed from' : 'added to'
      const next =
        addOnly || draft.kind === PRIVATE
          ? withRelays(draft, action.urls, access)
          : included && !changing
            ? withoutRelay(draft, url)
            : withRelay(draft, url, access)
      if (!included && next.entries.length === draft.entries.length)
        throw new Error(`already in ${text(draft.name)}`)
      const count = await personal.publish(next)
      message = `${verb} ${text(next.name)} · accepted by ${count} ${count === 1 ? 'relay' : 'relays'}`
    } catch (e) {
      error = e instanceof Error ? e.message : 'could not sign or publish this change'
    } finally {
      busy = false
    }
  }
</script>

<div class="quick">
  <h2 class="px-h1">{action.favorites ? 'add to favorites' : 'add to a list'}</h2>
  {#if action.urls.length > 1}
    <details bind:open={expanded}>
      <summary>{action.urls.length} selected relays</summary>
      {#if expanded}<div class="addresses">
          {#each action.urls as address (address)}
            <code>{address}</code>
          {/each}
        </div>{/if}
    </details>
  {:else if url}
    <code>{url}</code>
  {/if}
  {#if action.skipped}
    <div class="warn-text" role="alert">
      {action.skipped} invalid {action.skipped === 1 ? 'address' : 'addresses'} excluded
    </div>
  {/if}
  {#if message}
    <p class="ok-text" role="status">{message}</p>
  {:else}
    {#if !action.favorites}
      <div class="options" role="group" aria-label="choose a relay list">
        {#each lists as option (option.key)}
          <button aria-pressed={key === option.key} disabled={busy} onclick={() => select(option.key)}>
            <span class="ellipsis">{text(option.name)}</span>
            <span class="muted"
              >{option.kind === PRIVATE
                ? 'encrypted'
                : !action.bulk && option.entries.some((e) => e.url === url)
                  ? '✓ saved'
                  : option.entries.length}</span
            >
          </button>
        {/each}
        <button aria-pressed={!key} disabled={busy} onclick={() => select('')}>+ new relay set</button>
      </div>
      {#if !key}<input
          class="in"
          placeholder="set name"
          aria-label="set name"
          bind:value={name}
          maxlength="80"
        />{/if}
      {#if list?.kind === RELAYS}<AccessPicker
          value={access}
          change={(v) => (selectedAccess = v)}
          disabled={busy}
        />{/if}
    {/if}
    {#if addOnly && saved}
      <div class="muted">
        {alreadySaved
          ? `already in ${text(list!.name)}`
          : `${action.urls.length - saved} new · ${saved} already saved`}
      </div>
    {/if}
    <div class="muted">
      {$personal.readOnly
        ? 'sign in with a signer to edit lists'
        : list?.kind === PRIVATE
          ? 'your signer will encrypt this list before publishing.'
          : 'this change publishes a public list using your signer.'}
    </div>
    {#if error || $personal.error}<div role="alert" class="warn-text">{error || $personal.error}</div>{/if}
  {/if}
  <div class="row">
    <a href="/lists/" onclick={close}>manage lists</a>
    <span class="spacer"></span>
    {#if message}
      <button class="btn primary" onclick={close}>done</button>
    {:else}
      <button
        class="btn primary"
        disabled={busy ||
          !url ||
          alreadySaved ||
          $personal.saving ||
          !$personal.ready ||
          $personal.readOnly ||
          (!key && !name.trim())}
        onclick={publish}
      >
        {busy
          ? 'publishing…'
          : !$personal.ready && $personal.syncing
            ? 'syncing…'
            : changing
              ? 'update & publish'
              : included
                ? 'remove & publish'
                : 'add & publish'}
      </button>
    {/if}
  </div>
</div>

<style>
  .quick {
    padding: 22px;
    display: grid;
    gap: 14px;
  }
  .quick > * {
    min-width: 0;
  }
  summary {
    cursor: pointer;
    color: var(--fg);
  }
  .addresses {
    display: grid;
    gap: 4px;
    margin-top: 8px;
    /* plain dvh: this sheet is inlined under the 4 KB limit; zoomed, the list grows and the dialog scrolls */
    max-height: 20dvh;
    overflow: auto;
  }
  code {
    overflow-wrap: anywhere;
    color: var(--muted);
    font-size: 13px;
  }
  .options {
    display: grid;
    max-height: calc(44 * var(--dvh));
    overflow-y: auto;
    gap: 3px;
  }
  .options button {
    display: flex;
    justify-content: space-between;
    gap: 10px;
    align-items: center;
    color: var(--fg);
    background: none;
    border: 1px solid transparent;
    border-radius: var(--radius);
    padding: 6px 9px;
    font: inherit;
    cursor: pointer;
    min-width: 0;
  }
  .options button:hover {
    background: var(--surface-2);
  }
  .options button[aria-pressed='true'] {
    color: var(--primary-text);
    border-color: var(--primary);
    background: color-mix(in srgb, var(--primary) 8%, transparent);
  }
  .options .muted {
    white-space: nowrap;
  }
  .muted {
    font-size: 12px;
  }
</style>
