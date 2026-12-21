<script lang="ts">
  // The lists one relay is on, from the lists marker or a saved favorite's star: remove it from any of them, or
  // from all of them after a confirmation. Each list is a separate signed event, so they publish one at a time.
  import { get } from 'svelte/store'
  import { personal } from '../../personal/session.ts'
  import { PRIVATE, RELAYS, withoutRelay, type List } from '../../personal/lists.ts'
  import { text } from '../../domain/format.ts'
  import { relayPath } from '../../domain/relay-path.ts'

  let { url, close, add }: { url: string; close: () => void; add: () => void } = $props()
  const ACCESS = { both: 'read & write', read: 'read', write: 'write' } as const
  const lists = $derived(($personal.network?.lists ?? []).filter((l) => l.entries.some((e) => e.url === url)))
  const encrypted = $derived(($personal.network?.lists ?? []).some((l) => l.kind === PRIVATE && l.event))
  let busy = $state('')
  let confirming = $state(false)
  let message = $state('')
  let error = $state('')
  const blocked = $derived(!!busy || $personal.saving || !$personal.ready || $personal.readOnly)

  /** Re-read the list from the session right before each change, so one publish never undoes another. */
  async function removeFrom(key: string) {
    const list = get(personal).network?.lists.find((l) => l.key === key)
    if (!list) throw new Error('this list is gone. reopen it to review.')
    if (!list.entries.some((e) => e.url === url)) return list
    await personal.publish(withoutRelay(list, url))
    return list
  }
  async function remove(list: List) {
    busy = list.key
    error = ''
    message = ''
    try {
      await removeFrom(list.key)
      message = `removed from ${text(list.name)}`
    } catch (e) {
      error = `${text(list.name)}: ${e instanceof Error ? e.message : 'could not sign or publish this change'}`
    } finally {
      busy = ''
    }
  }
  async function removeAll() {
    const keys = lists.map((l) => [l.key, l.name] as const)
    confirming = false
    error = ''
    message = ''
    const done: string[] = []
    const failed: string[] = []
    for (const [key, name] of keys) {
      busy = key
      try {
        await removeFrom(key)
        done.push(text(name))
      } catch (e) {
        failed.push(`${text(name)} (${e instanceof Error ? e.message : 'could not publish'})`)
      }
    }
    busy = ''
    if (done.length) message = `removed from ${done.join(', ')}`
    if (failed.length) error = `not removed from ${failed.join(', ')}`
  }
</script>

<div class="manage">
  <h2 class="px-h1">your lists</h2>
  <a class="addr" href={relayPath(url)} onclick={close}>{url}</a>
  {#if !$personal.ready && $personal.syncing}
    <p class="muted" role="status">loading your relay lists…</p>
  {:else if lists.length}
    <ul class="lists" aria-label="lists with this relay">
      {#each lists as list (list.key)}
        {@const entry = list.entries.find((e) => e.url === url)}
        <li>
          <span class="grow name">
            <a
              class="ellipsis"
              href={`/lists/?list=${encodeURIComponent(list.key)}`}
              title={`manage ${text(list.name)}`}
              onclick={close}>{text(list.name)}</a
            >
            <span class="muted"
              >{list.kind === RELAYS && entry
                ? ACCESS[entry.access]
                : list.custom
                  ? 'relay set'
                  : text(list.description)}</span
            >
          </span>
          <button
            type="button"
            class="btn ghost xs"
            disabled={blocked}
            aria-label={`remove from ${text(list.name)}`}
            onclick={() => remove(list)}>{busy === list.key ? 'removing…' : 'remove'}</button
          >
        </li>
      {/each}
    </ul>
  {:else}
    <p class="muted">not on any of your lists</p>
  {/if}
  {#if encrypted}<p class="muted">your encrypted private list is not included until you open it.</p>{/if}
  {#if message}<p class="ok-text" role="status">{message}</p>{/if}
  {#if error || $personal.error}<p role="alert" class="warn-text">{error || $personal.error}</p>{/if}
  {#if $personal.readOnly}<p class="muted">sign in with a signer to edit lists</p>{/if}
  {#if confirming}
    <div class="confirm" role="group" aria-label="confirm removal">
      <p>
        Remove this relay from {lists.length}
        {lists.length === 1 ? 'list' : 'lists'}: {lists.map((l) => text(l.name)).join(', ')}? Each list is
        signed and published separately.
      </p>
      <div class="row">
        <span class="spacer"></span>
        <button type="button" class="btn ghost" onclick={() => (confirming = false)}>cancel</button>
        <button type="button" class="btn danger" disabled={blocked} onclick={removeAll}
          >remove from {lists.length === 1 ? 'list' : `${lists.length} lists`}</button
        >
      </div>
    </div>
  {:else}
    <div class="row">
      <a href="/lists/" onclick={close}>manage lists</a>
      <span class="spacer"></span>
      {#if lists.length}
        <button type="button" class="btn ghost" disabled={blocked} onclick={() => (confirming = true)}
          >remove from all lists</button
        >
      {/if}
      <button type="button" class="btn primary" disabled={!!busy} onclick={add}>add to a list</button>
    </div>
  {/if}
</div>

<style>
  .manage {
    padding: 22px;
    display: grid;
    gap: 14px;
  }
  .manage > * {
    min-width: 0;
    margin: 0;
  }
  .addr {
    overflow-wrap: anywhere;
    color: var(--muted);
    font: 13px var(--font-num);
  }
  .lists {
    display: grid;
    gap: 2px;
    margin: 0;
    padding: 0;
    list-style: none;
    max-height: calc(44 * var(--dvh));
    overflow-y: auto;
  }
  li {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 4px 6px 9px;
    border-radius: var(--radius);
  }
  li:hover {
    background: var(--surface-2);
  }
  .name {
    display: grid;
    min-width: 0;
  }
  .muted {
    font-size: 12px;
  }
  .danger {
    color: var(--bad-text);
    border-color: color-mix(in srgb, var(--bad) 45%, transparent);
    background: color-mix(in srgb, var(--bad) 10%, transparent);
  }
  .confirm {
    display: grid;
    gap: 10px;
    padding: 12px;
    border: 1px solid var(--bad);
    border-radius: var(--radius);
    background: color-mix(in srgb, var(--bad) 6%, transparent);
  }
  .confirm p {
    margin: 0;
  }
  .row {
    flex-wrap: wrap;
  }
</style>
