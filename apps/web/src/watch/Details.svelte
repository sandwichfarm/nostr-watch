<script lang="ts">
  import { identiconCells } from '../domain/pastel.ts'
  import type { Scene } from './scene.ts'
  import type { FeedStatus } from './model.ts'
  import type { Programme } from './programme.ts'
  import { scenes, diff, fieldName, networkName, type Panel } from './presentation.ts'
  import Icon from './Icon.svelte'
  import type { Recipient } from './ZapDialog.svelte'
  import { absoluteUtc, relativeAge } from './relative-time.ts'

  interface Props {
    overview: Programme['overview']
    panel: Panel | null
    cursor: number
    groups: string[]
    status: FeedStatus
    now: number
    select: (index: number) => void
    move: (by: number) => void
    lookup: (key: string) => Promise<string | null>
    zap: (recipient: Recipient) => void
  }
  let { overview: n, panel, cursor, groups, status, now, select, move, lookup, zap }: Props = $props()
  let chosen = $derived(panel?.rows[cursor])
  let page = $derived(Math.floor(cursor / 5) * 5)
  let kind = $derived<Scene>(panel?.kind ?? 'overview')
  let changes = $derived(chosen?.event.changes ?? [])
  let group = $derived<Recipient['role']>(kind === 'checks' ? 'operator' : 'monitor')
  let label = $derived(kind === 'checks' ? panel?.operator : panel?.monitor?.name)
  const format = (v: number) => v.toLocaleString('en-US')
  const pad = (v: number) => String(v).padStart(2, '0')
  const captions = {
    checks: ['Relay', 'Median open'],
    sweep: ['Sample checks', 'Open time'],
    init: ['New relays', 'Location'],
    update: ['Relay', 'Field'],
    version: ['Deployments', 'Version'],
  }
  const feed = {
    live: 'Listening for new activity',
    connecting: 'Connecting to monitors',
    offline: 'Offline · retrying',
    disabled: 'Live updates off in settings',
  }
</script>

{#snippet stats(items: [string | number | null, string, string?][])}
  <div class="stats">
    {#each items as [value, caption, unit]}
      <div class="stat">
        <b title={String(value ?? '—')}
          >{typeof value === 'number' ? format(value) : value || '—'}{#if unit && value !== null}<span
              >{unit}</span
            >{/if}</b
        ><small>{caption}</small>
      </div>
    {/each}
  </div>
{/snippet}

{#snippet comparison(floating: boolean)}
  {#each changes as change}
    {@const result = diff(change)}
    <div class={floating ? 'cap' : 'captions'}>
      {#if floating}<Icon name="update" />{/if}
      {change.field === 'nips' ? 'Supported NIPs' : fieldName[change.field]}
    </div>
    {#if result.before}<div class="diff" title={result.before}><span>−</span>{result.before}</div>{/if}
    {#if result.after}<div class="diff added" title={result.after}><span>+</span>{result.after}</div>{/if}
    {#if !result.before && !result.after}<div class="diff">Values not reported</div>{/if}
  {/each}
{/snippet}

<div id="leaders" aria-live="off">
  {#if kind === 'update' && chosen?.geo}
    {#key chosen}<div class="flyout">{@render comparison(true)}</div>{/key}
  {/if}
</div>

<aside id="focus" aria-live="off">
  {#key panel}
    <article>
      <div class="eyebrow">
        <Icon name={kind === 'overview' ? 'globe' : kind} />
        {scenes[kind].name}
        {#if panel}<span class="tag">{panel.replay && chosen ? 'Replay' : scenes[kind].tag}</span>{/if}
      </div>
      {#if !panel}
        <div class="small-title">Relays observed</div>
        <h1>{format(n.relays)}</h1>
        {@render stats([
          [n.checks, 'Checks'],
          [n.operators, 'Operators'],
          [n.median, 'Median open', 'ms'],
        ])}
        <div class="captions"><span>Network</span><span>Observed / total</span></div>
        {#each n.networks as item}
          <div class="coverage">
            <span>{networkName(item.name)}</span>
            <span class="meter" style:--pct={(100 * item.seen) / item.total + '%'}></span>
            <b>{format(item.seen)} <small>/ {format(item.total)}</small></b>
          </div>
        {/each}
        <p class="listening" data-status={status}><b></b>{feed[status]}</p>
        <p class="snapshot">
          Selected monitors · Snapshot {new Date(n.at * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC
        </p>
      {:else if !chosen}
        <div class="small-title">No new activity</div>
        <h1 class="tight">Standing by</h1>
        <p class="waiting">{scenes[panel.kind].waiting}</p>
        <p class="listening" data-status={status}><b></b>{feed[status]}</p>
      {:else}
        {#if panel.kind === 'checks' || panel.kind === 'sweep'}
          {@const pubkey = panel.key}
          <div class="small-title participant">
            {panel.kind === 'checks' ? 'Relay operator' : 'Reporting monitor'}
            {#if pubkey}
              {#await lookup(pubkey) then address}
                {#if address && label}
                  {@const target = { pubkey, address, name: label, role: group } satisfies Recipient}
                  <button
                    id="zap"
                    aria-label={'Zap ' + label}
                    title={'Zap ' + address}
                    aria-haspopup="dialog"
                    onclick={() => zap(target)}><Icon name="zap" /> Zap</button
                  >
                {/if}
              {/await}
            {/if}
          </div>
          <div class="title">
            {#if panel.kind === 'checks' && panel.key}
              <svg class="identity" aria-hidden="true" viewBox="0 0 5 5" shape-rendering="crispEdges">
                {#each identiconCells(panel.key) as [x, y]}<rect {x} {y} width="1" height="1" />{/each}
              </svg>
            {:else if panel.kind === 'sweep'}<span class="radar"><Icon name="sweep" /></span>{/if}
            <h1 class:tight={(label?.length ?? 0) > 9} title={label}>{label}</h1>
          </div>
          {#if panel.kind === 'checks'}
            {@render stats([
              [panel.events.length, 'Checks'],
              [panel.monitors, 'Monitors'],
              [panel.relays, 'Relays'],
            ])}
          {:else}
            {@render stats([
              [panel.relays, 'Relays'],
              [panel.operators, 'Operators'],
              [panel.countries, 'Countries'],
            ])}
          {/if}
        {:else if panel.kind === 'init'}
          <div class="small-title">New to this monitor</div>
          <h1 class="tight" class:long={chosen.name.length > 24} title={chosen.url}>{chosen.name}</h1>
          <p class="lead">{chosen.place} <span>·</span> {chosen.event.monitor.name} monitor</p>
          {@render stats([
            [chosen.ms, 'Open time', 'ms'],
            [chosen.event.relay.family, 'Software'],
          ])}
        {:else if panel.kind === 'update'}
          <div class="small-title">Changes to {panel.relays} {panel.relays === 1 ? 'relay' : 'relays'}</div>
          <h1 class="tight" class:long={chosen.name.length > 24} title={chosen.url}>{chosen.name}</h1>
          <div class="change">{@render comparison(false)}</div>
        {:else}
          <div class="small-title">Version detected</div>
          <div class="title">
            <h1 class:tight={panel.family.length > 8} title={panel.family}>{panel.family}</h1>
            <b class="release" title={panel.version}>{panel.version}</b>
          </div>
          <p class="lead">First seen since the software snapshot</p>
          <div class="adoption">
            <b
              >{format(panel.relays)}
              <span>of {format(panel.total)} {panel.family} {panel.total === 1 ? 'relay' : 'relays'}</span></b
            >
            <small>{panel.percent < 1 ? '<1' : Math.round(panel.percent)}%</small>
          </div>
          <div class="segments" style:--pct={panel.percent + '%'}></div>
        {/if}

        <div class="captions with-age">
          <span
            >{panel.kind === 'checks' && panel.rows.length < panel.relays
              ? 'Sample relays'
              : captions[panel.kind][0]}</span
          ><time
            class="event-age"
            datetime={new Date(chosen.event.at * 1000).toISOString()}
            title={absoluteUtc(chosen.event.at)}>{relativeAge(chosen.event.at, now)}</time
          ><span>{captions[panel.kind][1]}</span>
        </div>
        {#each panel.rows.slice(page, page + 5) as row, i (row.url)}
          <button
            data-orbit={!row.geo}
            title={row.geo ? row.url : row.url + ' · ' + row.place + ' · In orbit'}
            aria-pressed={cursor === page + i}
            data-row={page + i}
            class="line"
            onclick={() => select(page + i)}
          >
            <em></em><small
              >{#if row.geo}{row.cc || '—'}{:else}<Icon name="satellite" />{/if}</small
            >
            <span class="name">{row.name}</span>
            <strong>
              {#if panel.kind === 'checks' || panel.kind === 'sweep'}
                {#if panel.kind === 'sweep' && row.ms !== null}<span
                    class="bar"
                    style:--level={Math.max(3, (100 * row.ms) / panel.maxTime) + '%'}
                  ></span>{/if}
                {row.ms ?? '—'}{#if row.ms !== null}<span> ms</span>{/if}
              {:else if panel.kind === 'init'}{row.place}
              {:else if panel.kind === 'update'}{row.event.changes
                  ?.map((c) => fieldName[c.field])
                  .join(' · ')}
              {:else}{panel.version}{/if}
            </strong>
          </button>
        {/each}

        {#if panel.kind === 'checks' || panel.kind === 'sweep'}
          <div class="pager">
            <button disabled={groups.length < 2} aria-label={'Previous ' + group} onclick={() => move(-1)}
              ><Icon name="left" /></button
            >
            <button disabled={groups.length < 2} aria-label={'Next ' + group} onclick={() => move(1)}
              ><Icon name="right" /></button
            >
            <span
              >{panel.kind === 'checks' ? 'Operator' : 'Monitor'}
              <strong>{pad(groups.indexOf(panel.key) + 1)}</strong>
              / {pad(groups.length)}</span
            >
          </div>
        {/if}
      {/if}
    </article>
  {/key}
</aside>

<style>
  :global(#watch #focus .captions.with-age) {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 92px minmax(0, 1fr);
    gap: 4px;
  }

  .captions.with-age > span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .captions.with-age > span:last-child {
    text-align: right;
  }

  .event-age {
    width: 92px;
    color: #87a3a0;
    font: clamp(9px, 0.76vw, 11px) / 1.2 var(--mono);
    letter-spacing: 0;
    text-align: center;
    text-transform: none;
    white-space: nowrap;
  }
</style>
