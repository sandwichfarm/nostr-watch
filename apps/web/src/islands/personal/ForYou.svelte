<script lang="ts">
  import { personal } from '../../personal/session.ts'
  import { RELAYS, SET, FAVORITES } from '../../personal/lists.ts'
  import type { Network } from '../../personal/network.ts'
  import { localMonitor, localResult } from '../../local/monitor.ts'
  import { probeTarget } from '../../local/targets.ts'
  import { reachable } from '../../local/protocol.ts'
  import { relayPath } from '../../domain/relay-path.ts'
  import { text } from '../../domain/format.ts'
  import RelayIdent from '../../ui/RelayIdent.svelte'
  import RelayActions from '../../ui/RelayActions.svelte'
  import Avatar from './Avatar.svelte'

  let { network }: { network: Network } = $props()
  let filter = $state('following')
  let search = $state('')
  let limit = $state(60)
  const mine = $derived(network.lists.find((l) => l.kind === RELAYS)!.entries)
  const favorites = $derived(
    new Set(
      network.lists.find((l) => l.kind === SET && l.identifier === FAVORITES)!.entries.map((e) => e.url),
    ),
  )
  const suggested = $derived(
    network.relays.filter((r) => r.additional > 0).sort((a, b) => b.additional - a.additional),
  )
  const rows = $derived.by(() => {
    const q = search.trim().toLowerCase()
    const base =
      filter === 'more reach'
        ? suggested
        : network.relays.filter((r) =>
            filter === 'favorites'
              ? favorites.has(r.url)
              : filter === 'mine'
                ? r.mine.length
                : r.users.length,
          )
    return base
      .filter(
        (r) => !q || r.url.toLowerCase().includes(q) || r.users.some((p) => p.name.toLowerCase().includes(q)),
      )
      .sort((a, b) => (filter === 'following' ? b.users.length - a.users.length : 0))
  })
  const peak = $derived(rows.reduce((max, r) => Math.max(max, r.users.length), 1))
</script>

<div class="vitals">
  {#each [['following', network.follows.length], ['with relay lists', network.resolved], ['network relays', network.relays.length], ['read / write', mine.length], ['favorites', favorites.size], ['already reached', network.covered]] as [label, amount]}
    <div class="tile"><span class="px-label">{label}</span><span class="px-kpi">{amount}</span></div>
  {/each}
</div>

<div class="grid-2 section">
  <section class="panel">
    <div class="panel-head">
      <h2 class="px-label">your reach</h2>
      <span class="end">NIP-65</span>
    </div>
    <p>
      Your write relays overlap with the read relays of <b>{network.covered} of {network.follows.length}</b> people
      you follow.
    </p>
    <div class="reach" aria-hidden="true">
      <div style:width={`${(100 * network.covered) / Math.max(1, network.follows.length)}%`}></div>
    </div>
  </section>
  <section class="panel">
    <div class="panel-head">
      <h2 class="px-label">expand your reach</h2>
      {#if suggested.length}<button class="btn ghost xs end" onclick={() => (filter = 'more reach')}
          >all suggestions →</button
        >{/if}
    </div>
    {#if suggested.length}
      {@const best = suggested[0]!}
      <div class="row wrap">
        <a href={relayPath(best.url)} class="row grow"
          ><RelayIdent url={best.url} /><strong class="ellipsis">{best.url.replace(/^wss?:\/\//, '')}</strong
          ></a
        >
        <span class="badge ok">+{best.additional} {best.additional === 1 ? 'person' : 'people'}</span>
        <button class="btn xs" aria-haspopup="dialog" data-add-relay={best.url} data-add-write
          >use for writing</button
        >
      </div>
    {:else}
      <p class="muted">
        {$personal.syncing
          ? 'looking up relays for the people you follow…'
          : 'no additional read relays found in the available lists.'}
      </p>
    {/if}
  </section>
</div>

<div class="row wrap filters section">
  <h2 class="px-label">relay network</h2>
  <div class="chips" role="group" aria-label="your network">
    {#each ['following', 'mine', 'favorites', 'more reach'] as name}
      <button
        class="chip"
        aria-pressed={filter === name}
        onclick={() => {
          filter = name
          limit = 60
        }}>{name}</button
      >
    {/each}
  </div>
  <span class="spacer"></span>
  {#if $localMonitor.pending}
    <a class="muted" href="/monitors/local/">{$localMonitor.pending} checks left</a>
  {:else if network.relays.some((r) => probeTarget(r.url))}
    <button
      class="btn"
      disabled={$personal.syncing}
      title="check the public relays in your network directly. they will see your IP address."
      onclick={() => localMonitor.checkNetwork()}>probe my network</button
    >
  {/if}
  <input
    class="in"
    aria-label="filter relays or people"
    type="search"
    placeholder="filter relays or people…"
    bind:value={search}
  />
</div>
<div class="table-wrap">
  <table class="dt personal-table network-table" aria-label="your relay network">
    <thead
      ><tr
        ><th>relay</th><th>used by</th><th class="num">readers</th><th class="num">writers</th><th class="num"
          >more reach</th
        ><th>your lists</th><th>local tests</th></tr
      ></thead
    >
    <tbody>
      {#each rows.slice(0, limit) as r (r.url)}
        {@const local = localResult($localMonitor, r.url)}
        <tr>
          <td class="host"
            ><span class="row relay-name-actions"
              ><a href={relayPath(r.url)}
                ><RelayIdent url={r.url} /><span class="ellipsis">{r.url.replace(/^wss?:\/\//, '')}</span></a
              ><RelayActions url={r.url} /></span
            ></td
          >
          <td data-label="used by">
            <div
              class="row"
              title={r.users
                .slice(0, 50)
                .map((p) => text(p.name))
                .join(', ')}
            >
              <span class="num">{r.users.length}</span>
              <span class="bar"><i style:width={`${(100 * r.users.length) / peak}%`}></i></span>
              <span class="people"
                >{#each r.users.slice(0, 3) as profile (profile.pubkey)}<Avatar
                    {profile}
                    size={20}
                  />{/each}</span
              >
            </div>
          </td>
          <td class="num" data-label="readers">{r.readers}</td><td class="num" data-label="writers"
            >{r.writers}</td
          >
          <td class="num" data-label="more reach" class:ok-text={!!r.additional}
            >{r.additional ? `+${r.additional}` : '—'}</td
          >
          <td
            ><span
              class="ellipsis membership"
              class:no-lists={!r.mine.length}
              title={r.mine.map((n) => text(n)).join(', ')}
              >{r.mine.map((n) => text(n)).join(', ') || '—'}</span
            ></td
          >
          <td>
            {#if !probeTarget(r.url)}—
            {:else}<button
                class="btn ghost xs"
                disabled={$localMonitor.pending > 0 && localMonitor.busy(r.url)}
                onclick={() => localMonitor.check(r.url)}
                title="check directly from this browser"
                >{#if local}<span
                    class="state"
                    class:online={reachable(local)}
                    class:offline={!reachable(local)}
                    >{local.open === null ? local.outcome : `${local.open} ms`}</span
                  >
                {:else}{$localMonitor.pending > 0 && localMonitor.busy(r.url)
                    ? 'checking…'
                    : 'probe'}{/if}</button
              >{/if}
          </td>
        </tr>
      {:else}
        <tr
          ><td colspan="8"
            ><div class="empty">
              {$personal.syncing
                ? 'loading relay lists…'
                : filter === 'following' && !network.follows.length
                  ? 'no follows found. choose mine to see your relays.'
                  : 'no matching relays'}
            </div></td
          ></tr
        >
      {/each}
    </tbody>
  </table>
</div>
{#if rows.length > limit}<button class="btn more" onclick={() => (limit += 60)}>show more</button>{/if}
<p class="muted note">
  Based on public relay lists and contact hints. Read and write counts come from NIP-65. Refreshed every five
  minutes while this tab is visible. Probes connect directly to relays and reveal your IP address.
</p>

<style>
  .panel {
    align-self: stretch;
  }
  .panel p {
    margin: 0;
  }
  .filters {
    margin-bottom: 10px;
  }
  .dt tr {
    cursor: default;
  }
  .dt td.host a {
    max-width: 320px;
  }
  .membership {
    display: block;
    max-width: 200px;
  }
  .people {
    display: flex;
    padding-left: 4px;
  }
  .people :global(.avatar-wrap) {
    margin-left: -4px;
    box-shadow: 0 0 0 1px var(--surface);
  }
  .bar,
  .reach {
    height: 5px;
    width: 70px;
    display: block;
    background: var(--surface-2);
  }
  .reach {
    width: 100%;
    margin-top: 10px;
  }
  .bar i,
  .reach div {
    display: block;
    height: 100%;
    background: var(--primary);
  }
  .note,
  .more {
    margin-top: 12px;
    font-size: 12px;
  }
  @media (max-width: 559px) {
    .filters .in {
      width: 100%;
    }
  }
</style>
