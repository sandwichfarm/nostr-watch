<script lang="ts">
  import './tables.css'
  import { personal } from '../../personal/session.ts'
  import { text, ago } from '../../domain/format.ts'
  import { timeMode } from '../../prefs/modes.svelte.ts'
  import Avatar from './Avatar.svelte'
  import ForYou from './ForYou.svelte'
  import ListManager from './ListManager.svelte'

  const lists = location.pathname === '/lists/'
  const network = $derived($personal.network)
</script>

<div class="page-head row wrap">
  {#if network}<Avatar profile={network.profile} size={30} />{/if}
  <h1 class="px-h1">{lists ? 'relay lists' : 'for you'}</h1>
  {#if network}
    <span class="muted ellipsis owner">{text(network.profile.name, 64)}</span>
    {#if $personal.readOnly}<span class="badge">read only</span>{/if}
    <div class="end row wrap">
      <span class="muted" role="status"
        >{$personal.syncing
          ? 'refreshing…'
          : $personal.refreshed
            ? `updated ${ago($personal.refreshed, Date.now(), timeMode())}`
            : ''}</span
      >
      <button
        class="btn ghost xs"
        disabled={$personal.syncing || $personal.saving}
        onclick={() => personal.refresh()}>refresh</button
      >
      <a class="btn" href="/monitors/local/">local tests</a>
      <a class="btn" href={lists ? '/for-you/' : '/lists/'}>{lists ? 'for you' : 'manage lists'}</a>
    </div>
  {/if}
</div>

{#if !network}
  <div class="panel empty">
    <h2 class="px-h2">{lists ? 'manage your Nostr relay lists' : 'see the relays your network uses'}</h2>
    <p class="muted">
      Sign in to load your profile, follows and lists. You can also explore with a read-only public key.
    </p>
    <div class="row">
      <button class="btn primary" data-sign-in>sign in</button>
      <a href="/monitors/local/" class="btn ghost">local tests</a>
    </div>
  </div>
{:else}
  {#if $personal.error}<p role="alert" class="warn-text">{$personal.error}</p>{/if}
  {#key network.profile.pubkey}
    {#if lists}<ListManager {network} />{:else}<ForYou {network} />{/if}
  {/key}
{/if}

<style>
  .page-head {
    gap: 10px;
  }
  .owner {
    max-width: 200px;
  }
  .end {
    margin-left: auto;
    font-size: 12px;
  }
  .empty p {
    margin: 2px auto 10px;
  }
  @media (max-width: 680px) {
    .end {
      width: 100%;
      margin-top: 4px;
    }
  }
</style>
