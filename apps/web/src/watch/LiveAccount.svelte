<script module lang="ts">
  import type { Account } from '../personal/session.ts'
  // Only expose access to the current account. Signer instances stay out of reactive UI state.
  export type Viewer = () => Account | null
</script>

<script lang="ts">
  import { onMount } from 'svelte'
  import type { Sigport } from '@sigport/core'
  import { activeAccountId, activeAccountKey } from '../personal/active-account.ts'
  import { identiconCells } from '../domain/pastel.ts'
  import Icon from './Icon.svelte'

  let { change }: { change: (viewer: Viewer) => void } = $props()
  let session: Sigport | undefined
  let publishedAccount: Account | null | undefined
  let stored: string | null = null
  let disposed = false
  let dialog: HTMLDialogElement
  let panel = $state<HTMLDivElement>()
  let key = $state('')
  let readOnly = $state(false)
  let error = $state(false)
  let label = $derived(key ? 'Your account' : 'Sign in')

  function update() {
    const active = session?.getState().active ?? null
    stored = activeAccountId()
    if (active === publishedAccount) return
    publishedAccount = active
    key = active?.pubkey ?? ''
    readOnly = active?.type === 'readonly'
    change(() => (stored === activeAccountId() ? (session?.getState().active ?? null) : null))
  }

  async function load() {
    const api = await import('../personal/sigport.ts')
    if (disposed) return
    if (!session) {
      session = api.createLogin()
      session.subscribe((state) => {
        if (state.active === publishedAccount) return
        update()
        dialog.close()
      })
      update()
    }
    return api
  }

  async function restore() {
    session?.destroy()
    session = undefined
    if (activeAccountId()) {
      try {
        await load()
        return
      } catch {
        // Keep public reactions available even if a signer cannot be restored.
      }
    }
    update()
  }

  async function open() {
    error = false
    dialog.showModal()
    if (key) return
    try {
      const api = await load()
      if (!api || !dialog.open || key || !session) return
      panel?.replaceChildren(api.signInPanel(session, 'React to Live with your Nostr account.'))
    } catch {
      error = true
    }
  }

  function refresh() {
    if (stored === activeAccountId()) return
    dialog.close()
    void restore()
  }

  onMount(() => {
    void restore()
    return () => {
      disposed = true
      session?.destroy()
      session = undefined
    }
  })
</script>

<svelte:window
  onstorage={(event) => {
    if (event.key === activeAccountKey || event.key === null) refresh()
  }}
  onpageshow={refresh}
/>
<button id="live-account" aria-haspopup="dialog" aria-label={label} title={label} onclick={open}>
  {#if key}
    <svg class="avatar" aria-hidden="true" viewBox="0 0 5 5" shape-rendering="crispEdges">
      {#each identiconCells(key) as [x, y]}<rect {x} {y} width="1" height="1" />{/each}
    </svg>
    <span>Account</span>
  {:else}
    <Icon name="user" /><span>Sign in</span>
  {/if}
</button>

<dialog
  bind:this={dialog}
  id="live-login"
  aria-label={label}
  onclick={(event) => {
    if (event.target === dialog) dialog.close()
  }}
  onclose={() => {
    panel?.replaceChildren()
    session?.back()
  }}
>
  <div class="inner">
    <button class="dismiss" aria-label="Close dialog" onclick={() => dialog.close()}
      ><Icon name="close" /></button
    >
    {#if key}
      <div class="account">
        <h2>Your account</h2>
        <p>{readOnly ? 'Read only' : 'Signed in'} · {key.slice(0, 10)}…{key.slice(-8)}</p>
        <button class="sign-out" onclick={() => session?.signOut()}>Sign out</button>
      </div>
    {:else}
      <div class="panel" bind:this={panel}></div>
      {#if error}<p role="alert">Sign-in couldn’t load. Close and try again.</p>{/if}
      <a href="https://sigport.dev/" rel="noopener noreferrer" target="_blank">powered by sigport.dev</a>
    {/if}
  </div>
</dialog>

<style>
  #live-account {
    min-width: 24px;
    font: 13px var(--mono);
    gap: 6px;
  }
  #live-account .avatar {
    width: 16px;
    height: 16px;
    fill: var(--mint);
    stroke: none;
  }
  #live-login {
    position: fixed;
    inset: 0;
    margin: auto;
    padding: 0;
    width: min(410px, 94vw);
    max-height: 92%;
    border: 1px solid #335953;
    border-radius: 9px;
    color: var(--fg);
    background: #071415;
    box-shadow: 0 22px 80px #000a;
  }
  #live-login::backdrop {
    background: rgb(0 10 12 / 57%);
    backdrop-filter: blur(4px);
  }
  .inner {
    position: relative;
  }
  .account {
    padding: 26px;
  }
  .account h2 {
    font:
      550 22px Geist,
      sans-serif;
    margin: 0;
  }
  .account p,
  [role='alert'] {
    margin: 16px 0 24px;
    color: var(--sub);
    font: 13px var(--mono);
  }
  #live-login .sign-out {
    border: 1px solid #335953;
    padding: 0 18px;
    border-radius: 4px;
    color: var(--mint);
  }
  #live-login .dismiss {
    position: absolute;
    top: 8px;
    right: 9px;
    width: 38px;
    z-index: 1;
  }
  #live-login a {
    display: block;
    text-align: center;
    color: var(--sub);
    padding: 0 0 18px;
    font-size: 12px;
  }
  .panel:empty {
    padding: 52px 0 32px;
    text-align: center;
  }
  .panel:empty::before {
    content: 'Opening sign-in…';
  }
  .panel :global(sigport-signin) {
    --sigport-font: Geist, sans-serif;
    --sigport-mono: var(--mono);
    --sigport-bg: #071415;
    --sigport-raised: #0c2020;
    --sigport-sunken: #030b0d;
    --sigport-radius: 5px;
    --sigport-line: #264741;
    --sigport-line-strong: #47796f;
    --sigport-ink: var(--fg);
    --sigport-muted: #a4bebb;
    --sigport-top-bg: #0c2020;
    --sigport-accent: var(--mint);
    --sigport-accent-ink: var(--bg);
    --sigport-ok: var(--mint);
    --sigport-danger: #ff978a;
  }
  .panel :global(sigport-signin::part(card)) {
    border: 0;
    box-shadow: none;
  }
  @media (max-width: 1050px) {
    #live-account span {
      display: none;
    }
  }
</style>
