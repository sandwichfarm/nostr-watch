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
    withoutRelay,
    type Access,
  } from '../../personal/lists.ts'
  import { text } from '../../domain/format.ts'
  import AccessPicker from './AccessPicker.svelte'

  let { url, close, write = false }: { url: string; close: () => void; write?: boolean } = $props()
  let choice = $state<string>()
  const key = $derived(choice ?? (write ? listKey(RELAYS) : listKey(SET, FAVORITES)))
  let name = $state('')
  let selectedAccess = $state<Access>()
  let message = $state('')
  let error = $state('')
  let busy = $state(false)
  const lists = $derived($personal.network?.lists ?? [])
  const list = $derived(lists.find((l) => l.key === key))
  const included = $derived(list?.entries.find((e) => e.url === url))
  // Upgrading a read relay to a write destination retains the user's existing read access.
  const access = $derived(
    selectedAccess ??
      (write && list?.kind === RELAYS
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
      if (draft.kind === PRIVATE && draft.entries.some((e) => e.url === url))
        throw new Error('already in private relays')
      const verb = changing ? 'updated' : included ? 'removed from' : 'added to'
      const next = included && !changing ? withoutRelay(draft, url) : withRelay(draft, url, access)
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
  <h2 class="px-h1">add to a list</h2>
  <code>{url}</code>
  {#if message}
    <p class="ok-text" role="status">{message}</p>
  {:else}
    <div class="options" role="group" aria-label="choose a relay list">
      {#each lists as option (option.key)}
        <button aria-pressed={key === option.key} disabled={busy} onclick={() => select(option.key)}>
          <span class="ellipsis">{text(option.name)}</span>
          <span class="muted"
            >{option.kind === PRIVATE
              ? 'encrypted'
              : option.entries.some((e) => e.url === url)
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
  code {
    overflow-wrap: anywhere;
    color: var(--muted);
    font-size: 13px;
  }
  .options {
    display: grid;
    max-height: 44dvh;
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
