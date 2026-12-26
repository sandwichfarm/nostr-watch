<script lang="ts">
  import { onMount, tick } from 'svelte'
  import type { Sigport } from '@sigport/core'
  import { localMonitor } from '../../local/monitor.ts'
  import { personal } from '../../personal/session.ts'
  import { activeAccountId } from '../../personal/active-account.ts'
  import { listAction, listTriggers, type ListAction } from './list-action.ts'
  import { text } from '../../domain/format.ts'
  import Avatar from './Avatar.svelte'
  import QuickAdd from './QuickAdd.svelte'
  import UiIcon from '../../ui/UiIcon.svelte'
  import PixelIcon from '../../ui/PixelIcon.svelte'

  let {
    indexers,
    initialOpen = false,
    initialAction,
  }: { indexers: string[]; initialOpen?: boolean; initialAction?: ListAction } = $props()
  let menu = $state(false)
  let container: HTMLDivElement
  let trigger = $state<HTMLButtonElement>()
  let dialog: HTMLDialogElement
  let host = $state<HTMLDivElement>()
  let pending = $state.raw<ListAction>()
  let error = $state('')
  let session: Sigport | undefined
  let loading: Promise<Sigport> | undefined
  const profile = $derived($personal.network?.profile)
  let ProbeConsent = $state<typeof import('./ProbeConsent.svelte').default>()
  let RelayLists = $state<typeof import('./RelayLists.svelte').default>()
  let listsError = $state('')
  // The lists review loads on its first use.
  $effect(() => {
    if (RelayLists || !pending?.manage) return
    void import('./RelayLists.svelte')
      .then((component) => (RelayLists = component.default))
      .catch(() => (listsError = 'your lists could not load. close this panel and retry.'))
  })

  $effect(() => {
    if (ProbeConsent || !$localMonitor.consent) return
    void import('./ProbeConsent.svelte')
      .then((component) => (ProbeConsent = component.default))
      .catch(() => localMonitor.declineProbes('could not load the permission prompt. reload to retry.'))
  })

  function login() {
    return (loading ??= import('../../personal/sigport.ts')
      .then(({ createLogin }) => {
        session = createLogin()
        let active = session.getState().active
        personal.activate(active, indexers)
        session.subscribe((state) => {
          if (state.active === active) return
          active = state.active
          personal.activate(active, indexers)
          if (active && !pending) dialog.close()
        })
        return session
      })
      .catch((e) => {
        loading = undefined
        throw e
      }))
  }

  async function open(action?: ListAction) {
    pending = action
    menu = false
    error = ''
    if (!dialog.open) dialog.showModal()
    if (profile) return
    try {
      const [signer, { signInPanel }] = await Promise.all([login(), import('../../personal/sigport.ts')])
      await tick()
      if (!dialog.open) return
      if (signer.getState().active) {
        if (!pending) close()
        return
      }
      host?.replaceChildren(signInPanel(signer))
    } catch {
      error = 'sign-in could not load. close this panel and retry.'
    }
  }
  function close() {
    menu = false
    if (dialog.open) dialog.close()
  }
  function onClick(event: MouseEvent) {
    const target = event.target as Element
    if (!container.contains(target)) menu = false
    const button = target.closest<HTMLElement>(`${listTriggers}, [data-sign-in]`)
    if (!button || button.closest('.choreo-ghost')) return
    const action = listAction(button)
    if (action || !profile) void open(action)
  }
  function keydown(event: KeyboardEvent) {
    if (menu && event.key === 'Escape') {
      menu = false
      trigger?.focus()
    }
  }
  onMount(() => {
    document.addEventListener('astro:before-swap', close)
    // Let the account restore its blocklist before a persisted supplemental mode starts.
    const restoring = activeAccountId() ? login().catch(() => {}) : undefined
    if (restoring) void restoring.then(() => localMonitor.start())
    else localMonitor.start()
    if (initialOpen) void open(initialAction)
    return () => document.removeEventListener('astro:before-swap', close)
  })
</script>

<svelte:document onclick={onClick} onkeydown={keydown} />
<div class="user-menu" bind:this={container}>
  {#if profile}
    <button
      class="identity"
      bind:this={trigger}
      aria-label={`account, ${profile.name}`}
      aria-expanded={menu}
      onclick={() => (menu = !menu)}
    >
      <Avatar {profile} /><span class="ellipsis account-name">{text(profile.name, 40)}</span>
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"
        ><path d="m1 3 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.4" /></svg
      >
    </button>
    {#if menu}
      <nav class="account-pop" aria-label="account">
        <div class="who">
          <Avatar {profile} size={32} />
          <div>
            <strong class="ellipsis">{text(profile.name, 80)}</strong>
            <div class="muted">
              {$personal.readOnly ? 'read only · ' : ''}{$personal.syncing
                ? 'refreshing…'
                : `${$personal.network!.follows.length} following`}
            </div>
          </div>
        </div>
        <a href="/for-you/">for you <span>{$personal.network!.relays.length} relays</span></a>
        <a href="/lists/">relay lists <span>{$personal.network!.lists.length}</span></a>
        <a href="/monitors/local/">local tests</a>
        <button
          onclick={() => {
            menu = false
            session?.signOut()
          }}>sign out</button
        >
      </nav>
    {/if}
  {:else}
    <button class="iconbtn" aria-haspopup="dialog" aria-label="sign in" title="sign in" onclick={() => open()}
      ><PixelIcon name="user" /></button
    >
  {/if}
</div>

<dialog
  class="account-dialog"
  bind:this={dialog}
  aria-label={profile && pending
    ? pending.manage
      ? 'your lists'
      : pending.favorites
        ? 'add to favorites'
        : 'add to a list'
    : 'sign in'}
  onclose={() => {
    pending = undefined
    host?.replaceChildren()
    session?.back()
  }}
  onclick={(event) => {
    if (event.target === dialog) close()
  }}
>
  <div class="dialog-inner">
    <button class="iconbtn xs dismiss" aria-label="close dialog" onclick={close}><UiIcon name="x" /></button>
    {#if profile && pending?.manage && pending.urls[0]}
      {#if RelayLists}
        <RelayLists
          url={pending.urls[0]}
          {close}
          add={() => (pending = { ...pending!, manage: false, favorites: false })}
        />
      {:else if listsError}<p class="warn-text sigport" style:padding-top="48px" role="alert">{listsError}</p>
      {:else}<p class="sigport" style:padding-top="48px" role="status">opening your lists…</p>{/if}
    {:else if profile && pending}
      {#key pending}<QuickAdd action={pending} {close} />{/key}
    {:else}
      <div class="signin-panel" bind:this={host}></div>
      {#if error}<p class="warn-text" role="alert">{error}</p>{/if}
      <a class="sigport" href="https://sigport.dev/" rel="noopener noreferrer" target="_blank"
        >powered by sigport.dev</a
      >
    {/if}
  </div>
</dialog>
{#if ProbeConsent}<ProbeConsent />{/if}

<style>
  .user-menu {
    position: relative;
  }
  .identity {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 4px;
    height: 30px;
    color: var(--fg);
    border: 0;
    background: transparent;
    cursor: pointer;
    font: inherit;
    border-radius: var(--radius);
  }
  .identity:hover,
  .identity[aria-expanded='true'] {
    background: var(--surface-2);
  }
  .account-name {
    max-width: 112px;
  }
  .account-pop {
    position: absolute;
    top: calc(100% + 7px);
    right: 0;
    display: grid;
    gap: 2px;
    width: min(245px, 90vw);
    padding: 6px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    box-shadow: 0 8px 24px #0003;
  }
  .account-pop :is(a, button),
  .who {
    display: flex;
    gap: 10px;
    align-items: center;
    padding: 8px;
    border: 0;
    background: none;
    color: var(--fg);
    text-decoration: none;
    font: inherit;
    border-radius: var(--radius-s);
  }
  .account-pop :is(a, button):hover {
    background: var(--surface-2);
    cursor: pointer;
  }
  .account-pop span,
  .who .muted {
    font-size: 12px;
    color: var(--muted);
    margin-left: auto;
  }
  .who {
    padding-bottom: 12px;
    border-bottom: 1px solid var(--rule);
    margin-bottom: 4px;
  }
  .who strong {
    display: block;
    max-width: 150px;
  }
  .account-dialog {
    position: fixed;
    inset: 0;
    margin: auto;
    padding: 0;
    background: var(--surface);
    color: var(--fg);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    width: min(440px, 94vw);
    /* % of the viewport (a modal dialog is fixed): right under the large-screen zoom without a token */
    max-height: 92%;
    box-shadow: 0 18px 52px #0004;
  }
  .account-dialog::backdrop {
    background: var(--overlay);
    backdrop-filter: blur(3px);
  }
  .dialog-inner {
    position: relative;
  }
  .dismiss {
    position: absolute;
    top: 10px;
    right: 10px;
    z-index: 1;
  }
  .sigport {
    display: block;
    text-align: center;
    padding: 0 0 16px;
    font-size: 12px;
    color: var(--muted);
  }
  .signin-panel:empty {
    padding: 48px 0;
    text-align: center;
  }
  .signin-panel:empty::before {
    content: 'opening sign-in…';
  }
  .signin-panel :global(sigport-signin) {
    --sigport-font: var(--font-ui);
    --sigport-mono: var(--font-num);
    --sigport-bg: var(--surface);
    --sigport-raised: var(--surface);
    --sigport-sunken: var(--bg);
    --sigport-radius: var(--radius);
    --sigport-line: var(--border);
    --sigport-line-strong: var(--muted);
    --sigport-ink: var(--fg);
    --sigport-muted: var(--muted);
    --sigport-top-bg: var(--surface-2);
    --sigport-accent: var(--primary-text);
    --sigport-accent-ink: var(--bg);
    --sigport-danger: var(--bad-text);
    --sigport-ok: var(--primary-text);
  }
  .signin-panel :global(sigport-signin::part(card)) {
    border: 0;
    box-shadow: none;
  }
  .signin-panel :global(sigport-signin::part(title)) {
    font: var(--w-display) 22px var(--font-display);
  }
  @media (max-width: 1050px) {
    .account-name {
      display: none;
    }
  }
</style>
