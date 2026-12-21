<script lang="ts">
  // relay · overview (mockups js/pages/relay.js): vitals with micro-viz, per-monitor open rtt beside uptime, the check
  // and NIP-11 summaries that lead to the sub-pages, then peers. The build renders it into the static page; a relay
  // without a prerendered page renders it in the browser from the live lookup (FallbackLive.svelte). A line is drawn
  // only from readings over time; without history the viz keep their empty state, never invented values.
  import { relayTint } from '../../domain/pastel.ts'
  import { relayPath } from '../../domain/relay-path.ts'
  import { ago, text } from '../../domain/format.ts'
  import { operatorPath, softwarePath } from '../../seo/routes.ts'
  import {
    NIP_CELLS,
    checkSummary,
    fmtN,
    historyView,
    monRows,
    monitorName,
    nipHref,
    type Peer,
    type Peers,
  } from '../../layouts/relay-view.ts'
  import type { Snapshot, SnapshotRelay } from '../../sources/relay-lookup.ts'
  import HistoryPart from './HistoryPart.svelte'
  import LocalLatency from './LocalLatency.svelte'
  import { localMonitor } from '../../local/monitor.ts'
  import { applyMeasurements } from '../personal/measurements.ts'
  import RelayActions from '../../ui/RelayActions.svelte'
  import Updates from './Updates.svelte'

  let {
    relay: r,
    snap,
    peers = null,
    note,
    now,
    updates = null,
  }: {
    relay: SnapshotRelay
    snap: Snapshot
    /** null: not known here (the live lookup reads one relay), so the section is left out */
    peers?: Peers | null
    note: string
    /** ms */
    now: number
    /** where the updates panel reads from; `island`: the build renders a placeholder that mount.ts fills */
    updates?: { relays: string[]; monitors: string[]; names: Record<string, string>; island: boolean } | null
  } = $props()

  // A live overview can mount after a check has already finished.
  let vitals: HTMLDivElement
  $effect(() => {
    const main = vitals?.closest('main')
    if (main) applyMeasurements(main, r.url, $localMonitor)
  })

  const tint = $derived(relayTint(r.url))
  const count = (k: 'open' | 'read' | 'write') => r.observations.filter((o) => o[k] != null).length
  const times = (n: number) => `${n} monitor${n === 1 ? '' : 's'}`
  const reported = $derived(new Set(r.observations.map((o) => o.monitor)))
  const seenBy = $derived(r.observations.length || r.seenBy)
  const perMon = $derived(monRows(r, snap, 'open'))
  const sums = $derived(checkSummary(r))
  const checks = $derived(relayPath(r.url, 'checks')!)
  const info = $derived(relayPath(r.url, 'info')!)
  const byPk = $derived(new Map(snap.monitors.map((m) => [m.pubkey, m])))
  const history = $derived(historyView(r, (pk) => monitorName(byPk.get(pk), pk)))
  /** no history at build time: the browser looks for it and mounts over these parts (mount.ts) */
  const part = (p: string) =>
    r.uptime30d == null ? { 'data-history-part': p, 'data-relay': r.url, 'data-count': count('open') } : {}
  const tone = { ok: 'ok-text', warn: 'warn-text', muted: 'muted' } as const
  const iso = (t: number) => new Date(t * 1000).toISOString()
  const cols: { label: string; list: Peer[]; more: string | null }[] = $derived(
    peers
      ? [
          {
            label: 'same operator',
            list: peers.operator,
            more: r.operator ? operatorPath(r.operator) : null,
          },
          {
            label: 'same software',
            list: peers.software,
            more: r.software.family ? softwarePath(r.software.family) : null,
          },
          { label: 'same network (asn)', list: peers.network, more: null },
        ]
      : [],
  )
</script>

<div class="vitals" data-reveal="vitals" bind:this={vitals}>
  <div class="tile">
    <dl>
      <dt class="px-label">open</dt>
      <dd><span class="px-kpi">{fmtN(r.rtt.open)}</span><span class="unit">ms</span></dd>
    </dl>
    <div class="tile-time" {...part('open')}>
      <HistoryPart part="open" {history} {note} monitors={count('open')} />
    </div>
  </div>
  <div class="tile">
    <dl>
      <dt class="px-label">read</dt>
      <dd>
        <span class="px-kpi">{fmtN(r.rtt.read)}</span>{#if r.rtt.read != null}<span class="unit">ms</span
          >{/if}
      </dd>
    </dl>
    <span class="tile-note">{r.rtt.read == null ? 'not reported' : times(count('read'))}</span>
  </div>
  <div class="tile">
    <dl>
      <dt class="px-label">write</dt>
      <dd>
        <span class="px-kpi">{fmtN(r.rtt.write)}</span>{#if r.rtt.write != null}<span class="unit">ms</span
          >{/if}
      </dd>
    </dl>
    <span class="tile-note">{r.rtt.write == null ? 'no monitor tests writes' : times(count('write'))}</span>
  </div>
  <div class="tile" {...part('uptime')}><HistoryPart part="uptime" {history} {note} /></div>
  <div class="tile">
    <dl>
      <dt class="px-label">nips</dt>
      <dd><span class="px-kpi">{r.nips.length}</span></dd>
    </dl>
    <div class="nipcells" aria-hidden="true">
      {#each NIP_CELLS as n (n)}<i class={r.nips.includes(n) ? 'on' : ''} title={`nip-${n}`}></i>{/each}
    </div>
  </div>
  <div class="tile">
    <dl>
      <dt class="px-label">monitors</dt>
      <dd>
        <span class="px-kpi" data-local-count={seenBy}>{seenBy}</span><span
          class="unit"
          data-local-total={snap.monitors.length}>/{snap.monitors.length}</span
        >
      </dd>
    </dl>
    <div class="seenbar" aria-hidden="true">
      <i data-local-indicator hidden></i>
      {#each snap.monitors as m (m.pubkey)}<i class={reported.has(m.pubkey) ? 'on' : ''}></i>{/each}
    </div>
  </div>
</div>

<div class="grid-2 pair section">
  <section class="panel fill" data-reveal="card">
    <div class="panel-head">
      <h2 class="px-label">open rtt · per monitor</h2>
      <a class="end" href={checks}>all checks →</a>
    </div>
    <div class="fill-list mon-rows">
      <LocalLatency metric="open" max={Math.max(1, ...perMon.map((row) => row.value ?? 0))} overview />
      {#each perMon as p (p.monitor)}
        <div class="mon-row">
          <a href={p.href} class="ellipsis">{text(p.name, 60)}</a>
          <span class="bar tinted" style={`--rc-h: ${tint.h}; --rc-j: ${tint.j.toFixed(3)}`}
            ><i style={`width: ${p.pct.toFixed(2)}%`}></i></span
          >
          <span class="num">{p.value != null ? `${fmtN(p.value)} ms` : '—'}</span>
          <span class="muted num"><time datetime={iso(p.at)} data-ago>{ago(p.at * 1000, now)}</time></span>
        </div>
      {/each}
    </div>
  </section>
  <section class="panel" data-reveal="card" {...part('panel')}>
    <HistoryPart part="panel" {history} {note} />
  </section>
</div>

<div class="grid-2 pair section">
  <section class="panel" data-reveal="card">
    <div class="panel-head">
      <h2 class="px-label">checks</h2>
      <a class="end" href={checks}>per check →</a>
    </div>
    {#each sums as s (s.k)}
      <div class="sum-row"><span class="px-label">{s.k}</span> <span class={tone[s.tone]}>{s.v}</span></div>
    {/each}
  </section>
  <section class="panel" data-reveal="card">
    <div class="panel-head">
      <h2 class="px-label">nip-11</h2>
      <a class="end" href={info}>document and validation →</a>
    </div>
    <p class="clamp2">
      {#if r.description}{text(r.description, 600)}{:else}<span class="muted">no description</span>{/if}
    </p>
    <div class="row badges">
      <a class="badge" href={`${info}#validation`}>schema check in your browser</a>
      {#if r.requirements.payment}<span class="badge warn">payment required</span>{/if}
      {#if r.requirements.auth}<span class="badge">auth required</span>{/if}
    </div>
    <div class="chips">
      {#each r.nips as n (n)}<a class="chip xs" href={nipHref(n)}>{n}</a>{/each}
    </div>
  </section>
</div>

{#if updates}
  <div class="section" data-reveal="card">
    {#if updates.island}
      <div
        data-updates-island
        data-mode="panel"
        data-relay={r.url}
        data-live={updates.relays.join(',')}
        data-monitors={updates.monitors.join(',')}
        data-names={JSON.stringify(updates.names)}
      >
        <Updates url={r.url} start={false} />
      </div>
    {:else}
      <Updates url={r.url} relays={updates.relays} monitors={updates.monitors} names={updates.names} />
    {/if}
  </div>
{/if}
{#if cols.length}
  <div class="grid-3 section">
    {#each cols as c (c.label)}
      <section class="panel" data-reveal="card">
        <div class="panel-head">
          <h3 class="px-label">{c.label}</h3>
          {#if c.more}<span class="end"><a href={c.more}>all →</a></span>{/if}
        </div>
        {#each c.list as x (x.url)}
          <div class="peer" data-act-row>
            <span class={`state ${x.state}`}></span>
            <span class="row grow relay-name-actions"
              ><a class="ellipsis" href={x.href}>{text(x.host, 120)}</a><RelayActions url={x.url} /></span
            >
            <span class="muted num">{fmtN(x.open)}</span>
          </div>
        {:else}<p class="muted">none found</p>{/each}
      </section>
    {/each}
  </div>
{/if}
