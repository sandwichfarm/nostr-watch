<script lang="ts">
  // relay · updates (layouts/relay-updates.ts): what monitors saw change on the relay, from the `C` tags on their
  // kind 1066 checks. The overview shows the latest few in a panel; the updates tab all of them by day, with the
  // fields to filter by. The build renders the loading state; the browser reads the updates (updates-live.ts).
  import { onMount } from 'svelte'
  import type { NostrEvent } from 'applesauce-core/helpers'
  import { ago, text } from '../../domain/format.ts'
  import { normalizeRelayUrl, relayPath } from '../../domain/relay-path.ts'
  import { softwareFamily } from '../../domain/software-view.ts'
  import { monitorPath } from '../../seo/routes.ts'
  import {
    PANEL_ROWS,
    UPDATE_GROUPS,
    byDay,
    clock,
    groupsOf,
    relayUpdates,
    shortDate,
    updateStats,
    type UpdateGroup,
    type UpdateLine,
  } from '../../layouts/relay-updates.ts'
  import { timeMode } from '../../prefs/modes.ts'
  import { prefs } from '../../prefs/store.ts'
  import { liveAuthors } from '../../sources/monitors.ts'

  let {
    url,
    mode = 'panel',
    relays = [],
    monitors = [],
    names = {},
    version = null,
    nips = 0,
    start = true,
  }: {
    url: string
    mode?: 'panel' | 'page'
    /** the NIP-66 relays to ask; none leaves the list unavailable */
    relays?: string[]
    /** the build's default monitors; the visitor's choice wins (sources/monitors.ts › liveAuthors) */
    monitors?: string[]
    /** monitor pubkey → name */
    names?: Record<string, string>
    /** the relay's current version and NIP count, for the tab's tiles */
    version?: string | null
    nips?: number
    /** false renders the loading state only (the build) */
    start?: boolean
  } = $props()

  let events = $state<NostrEvent[]>([])
  let authors = $state<string[]>([])
  let phase = $state<'loading' | 'ready' | 'unavailable'>('loading')
  let now = $state(Math.floor(Date.now() / 1000))
  let only = $state<UpdateGroup | null>(null)
  let days = $state(10)

  const key = $derived(normalizeRelayUrl(url))
  const authorSet = $derived(new Set(authors))
  const updates = $derived(
    relayUpdates({
      events,
      monitors: { has: (pk) => !authorSet.size || authorSet.has(pk) },
      isRelay: (raw) => normalizeRelayUrl(raw) === key,
      family: softwareFamily,
      now,
    }),
  )
  const stats = $derived(updateStats(updates, now))
  const shown = $derived(only ? updates.filter((u) => groupsOf(u).includes(only!)) : updates)
  const grouped = $derived(byDay(shown))
  const all = $derived(relayPath(url, 'updates'))
  const nameOf = (pk: string) => names[pk] ?? pk.slice(0, 12)
  const iso = (t: number) => new Date(t * 1000).toISOString()
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
  const agoOf = (t: number) => ago(t * 1000, now * 1000, timeMode())
  const tone = (bit: string) => (bit.startsWith('+') ? 'ok-text' : bit.startsWith('−') ? 'bad-text' : '')
  const arrow = (l: UpdateLine) => l.text.split(' → ')

  /** the tab's count, once known */
  function countTab(n: number) {
    if (!all) return
    const a = document.querySelector<HTMLAnchorElement>(`nav.subnav a[href="${CSS.escape(all)}"]`)
    if (!a) return
    let c = a.querySelector<HTMLElement>('.count')
    if (!c) {
      c = document.createElement('span')
      c.className = 'count'
      a.append(c)
    }
    c.textContent = String(n)
    c.title = 'updates monitors reported'
  }

  onMount(() => {
    if (!start) return
    const p = prefs()
    if (!relays.length || !(p.get('sources.enabled') as string[]).includes('nip66')) {
      phase = 'unavailable'
      return
    }
    authors = liveAuthors(p.get('monitors.selected'), monitors)
    let stop = () => {}
    let tick: ReturnType<typeof setInterval> | undefined
    void import('./updates-live.ts').then(async (m) => {
      const { getRuntime } = await import('../../runtime/store.ts')
      stop = m.startUpdatesLive(getRuntime().pool as never, relays, url, authors, (got) => {
        now = Math.floor(Date.now() / 1000)
        events = got
        phase = 'ready'
        countTab(updates.length)
      })
      tick = setInterval(() => (now = Math.floor(Date.now() / 1000)), 60_000)
    })
    return () => {
      stop()
      clearInterval(tick)
    }
  })
</script>

{#snippet line(l: UpdateLine)}
  <span class="px-label" title={l.title}>{l.label}</span>
  <span class="ellipsis" title={l.title}>
    {#if l.field === 'nips'}
      {#each l.text.split(' ') as bit, i (i)}{i ? ' ' : ''}<span class={tone(bit)}>{bit}</span>{/each}
    {:else}
      {#each arrow(l) as v, i (i)}{#if i}<span class="muted arrow">→</span>{/if}{text(v, 120)}{/each}
    {/if}
  </span>
{/snippet}

{#if mode === 'panel'}
  <section class="panel updates-panel" data-reveal="card" data-updates={phase}>
    <div class="panel-head">
      <h2 class="px-label">updates</h2>
      <span class="end">
        {#if phase === 'ready' && stats.first != null}<span class="muted"
            >{stats.total} since {shortDate(stats.first, now)}</span
          >{/if}
        {#if all}<a href={all}>all updates →</a>{/if}
      </span>
    </div>
    {#if phase === 'loading'}
      <p class="muted" role="status">loading updates…</p>
    {:else if phase === 'unavailable'}
      <p class="muted">updates are not available right now.</p>
    {:else if !updates.length}
      <p class="muted">no updates reported for this relay.</p>
    {:else}
      {#each updates.slice(0, PANEL_ROWS) as u (u.id)}
        {#each u.lines as l, i (l.field)}
          <div class="sum-row update-row" class:cont={i < u.lines.length - 1}>
            {@render line(l)}
            {#if i === 0}<time class="num muted nowrap" datetime={iso(u.at)} data-ago>{agoOf(u.at)}</time
              >{:else}<span></span>{/if}
          </div>
        {/each}
      {/each}
    {/if}
  </section>
{:else}
  <div data-updates={phase}>
    <div class="vitals" data-reveal="vitals">
      <div class="tile">
        <dl>
          <dt class="px-label">last update</dt>
          <dd>
            <span class="px-kpi">{stats.last != null ? agoOf(stats.last).replace(/ ago$/, '') : '—'}</span
            >{#if stats.last != null && agoOf(stats.last).endsWith(' ago')}<span class="unit">ago</span>{/if}
          </dd>
        </dl>
        <span class="tile-note ellipsis"
          >{#if updates[0]}{updates[0].lines
              .map((l) => `${l.label} ${l.text}`)
              .join(' · ')}{:else}&nbsp;{/if}</span
        >
      </div>
      <div class="tile">
        <dl>
          <dt class="px-label">updates · 30d</dt>
          <dd><span class="px-kpi">{phase === 'ready' ? stats.recent : '—'}</span></dd>
        </dl>
        <span class="tile-note">{phase === 'ready' ? `${plural(stats.total, 'update')} in all` : ' '}</span>
      </div>
      <div class="tile">
        <dl>
          <dt class="px-label">version</dt>
          <dd><span class="px-kpi ellipsis">{text(version ?? '—', 24)}</span></dd>
        </dl>
        <span class="tile-note"
          >{phase === 'ready' ? `${plural(stats.byGroup.version, 'version change')}` : ' '}</span
        >
      </div>
      <div class="tile">
        <dl>
          <dt class="px-label">nips</dt>
          <dd><span class="px-kpi">{nips}</span></dd>
        </dl>
        <span class="tile-note"
          >{phase === 'ready' ? `${plural(stats.recentByGroup.nips, 'change')} in 30d` : ' '}</span
        >
      </div>
      <div class="tile">
        <dl>
          <dt class="px-label">keys</dt>
          <dd><span class="px-kpi">{phase === 'ready' ? stats.byGroup.keys : '—'}</span></dd>
        </dl>
        <span class="tile-note">owner and self key changes</span>
      </div>
      <div class="tile">
        <dl>
          <dt class="px-label">earliest update</dt>
          <dd><span class="px-kpi">{stats.first != null ? shortDate(stats.first, now) : '—'}</span></dd>
        </dl>
        <span class="tile-note ellipsis"
          >{#if stats.monitors.length}reported by {stats.monitors.slice(0, 3).map(nameOf).join(', ')}{stats
              .monitors.length > 3
              ? ` and ${stats.monitors.length - 3} more`
              : ''}{:else}&nbsp;{/if}</span
        >
      </div>
    </div>

    {#if phase === 'loading'}
      <p class="muted section" role="status">loading updates…</p>
    {:else if phase === 'unavailable'}
      <p class="muted section">updates are not available right now.</p>
    {:else if !updates.length}
      <p class="muted section">no updates reported for this relay.</p>
    {:else}
      <div class="chips update-filter section" role="group" aria-label="show updates to">
        <button type="button" class="chip xs" aria-pressed={only === null} onclick={() => (only = null)}
          >all <span class="num">{stats.total}</span></button
        >
        {#each UPDATE_GROUPS.filter((g) => stats.byGroup[g] > 0) as g (g)}
          <button
            type="button"
            class="chip xs"
            aria-pressed={only === g}
            onclick={() => ((only = only === g ? null : g), (days = 10))}
            >{g} <span class="num">{stats.byGroup[g]}</span></button
          >
        {/each}
      </div>
      {#each grouped.slice(0, days) as d (d.key)}
        <section class="panel section update-day">
          <div class="panel-head">
            <h2 class="px-label">{d.label}</h2>
            <span class="end muted">{plural(d.updates.length, 'update')} · {agoOf(d.updates[0]!.at)}</span>
          </div>
          {#each d.updates as u (u.id)}
            {#each u.lines as l, i (l.field)}
              <div class="sum-row update-row" class:cont={i < u.lines.length - 1}>
                {@render line(l)}
                {#if i === 0}
                  <span class="muted nowrap update-when"
                    ><time class="num" datetime={iso(u.at)}>{clock(u.at)}</time> ·
                    <a href={monitorPath(u.monitors[0]!)}>{text(nameOf(u.monitors[0]!), 40)}</a
                    >{#if u.monitors.length > 1}<span title={u.monitors.slice(1).map(nameOf).join(', ')}
                        >&nbsp;+{u.monitors.length - 1}</span
                      >{/if}</span
                  >
                {:else}<span></span>{/if}
              </div>
            {/each}
          {/each}
        </section>
      {/each}
      {#if grouped.length > days}
        <div class="row update-more section">
          <button type="button" class="btn xs" onclick={() => (days += 10)}>older updates</button>
          <span class="muted">{plural(grouped.length - days, 'more day')}</span>
        </div>
      {/if}
    {/if}
  </div>
{/if}

<style>
  /* the same columns as the checks summary (relay-section.css › .sum-row): label, what, when */
  .update-row.cont {
    border-bottom: 0;
  }
  .arrow {
    margin: 0 0.4em;
  }
  .updates-panel .end {
    display: inline-flex;
    gap: 12px;
  }
  .update-row .px-label {
    white-space: nowrap;
  }
  .update-filter button[aria-pressed='true'] {
    outline: 1px solid currentColor;
    font-weight: 600;
  }
  .update-filter .num {
    opacity: 0.7;
  }
  .update-more {
    gap: 10px;
    align-items: baseline;
  }
</style>
