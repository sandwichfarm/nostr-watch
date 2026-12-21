<script lang="ts" module>
  import type { LiveRelay } from '../../sources/relay-lookup.ts'
  import type { RelayPatch } from '../../sources/contract.ts'
  type Answer = { via: 'nip-66'; data: LiveRelay } | { via: 'api' | 'cvm'; data: RelayPatch }
  /** answers kept for the visit, so moving between a relay's tabs doesn't look it up again */
  const kept = new Map<string, { at: number; scope: string; answer: Answer }>()
  const KEEP_MS = 5 * 60_000
  export const forgetLookups = () => kept.clear()
</script>

<script lang="ts">
  import { onMount } from 'svelte'
  import { verifyEvent } from 'applesauce-core/helpers/event'
  import RelayIdent from '../../ui/RelayIdent.svelte'
  import Tabs from '../../ui/Tabs.svelte'
  import UiIcon from '../../ui/UiIcon.svelte'
  import { prefs } from '../../prefs/store.ts'
  import { getRuntime } from '../../runtime/store.ts'
  import { ago, text } from '../../domain/format.ts'
  import { historyNote } from '../../domain/home-view.ts'
  import { relayTint } from '../../domain/pastel.ts'
  import { relayPath } from '../../domain/relay-path'
  import { RELAY_TABS, monitorPath, type RelayTab } from '../../seo/routes.ts'
  import Updates from './Updates.svelte'
  import { fmtN, heroOf, historyView, monitorName } from '../../layouts/relay-view.ts'
  import LocalAction from '../personal/LocalAction.svelte'
  import { localMonitor, localResult } from '../../local/monitor.ts'
  import { probeTarget } from '../../local/targets.ts'
  import { timeMode } from '../../prefs/modes.svelte.ts'
  import { healthLog } from '../../sources/health-log.ts'
  import { runStateChain } from '../../sources/state-chain.ts'
  import { TEST_OVERRIDES, testRelayOverride } from './test-overrides.ts'
  import { liveAuthors } from '../../sources/monitors.ts'
  import { lookupRelay, type LookupPool } from '../../sources/relay-lookup.ts'
  import { resolveFallback, type FallbackTarget } from './relay-models'
  import { relaysOf, type CheckRow } from './checks-model'
  import Overview from './Overview.svelte'
  import Checks from './Checks.svelte'
  import Nip11Live from './Nip11Live.svelte'
  import Audit from './Audit.svelte'

  /**
   * A relay without a prerendered page, on the 404 page (at the relay's own address) and on /relays/_/ (`?url=wss://…`
   * or `?relay=/relays/…`). The address is canonicalised through the relay-path codec (never echoing raw input) and
   * the relay is looked up in the visitor's source order. Only an approved browser check can add a local result.
   */
  let {
    live = '',
    indexers = '',
    monitors = '',
    restBase,
    cvm,
    onnone = () => {},
    onfound = () => {},
  }: {
    live?: string
    indexers?: string
    monitors?: string
    restBase?: string
    cvm?: { pubkey: string; relays: string[] }
    onnone?: () => void
    onfound?: () => void
  } = $props()

  let target = $state<FallbackTarget | null>(null)
  let sub = $state<RelayTab>('')
  let answer = $state.raw<Answer | null>(null)
  let relays = $state.raw<string[]>([])
  let complete = $state(false)
  let fetchInfo = $state(false)
  let now = $state(Date.now())
  const got = $derived(answer?.via === 'nip-66' ? answer.data : null)
  const patch = $derived(answer && answer.via !== 'nip-66' ? answer.data : null)
  const local = $derived(target?.ok ? localResult($localMonitor, target.url) : undefined)
  const canConnect = $derived(
    target?.ok && !!probeTarget(target.url) && !$localMonitor.blocked.has(target.url),
  )
  const waiting = $derived.by(() => {
    void $localMonitor.pending
    return target?.ok && ($localMonitor.consent?.url === target.url || localMonitor.busy(target.url))
  })
  const none = $derived(complete && !answer && !local && !waiting)

  // the site's form of a relay url: a relay at the host's root keeps its trailing slash; one with a path doesn't
  const shown = $derived(
    target?.ok ? (/^wss?:\/\/[^/]+$/i.test(target.url) ? `${target.url}/` : target.url) : '',
  )
  const host = $derived(shown.replace(/^wss?:\/\//, '').replace(/\/$/, ''))
  const relay = $derived(got?.relay ?? null)
  const hero = $derived(got ? heroOf(got.relay, got.snap) : null)
  const tint = $derived(relayTint(shown))
  const names = $derived(new Map(got?.snap.monitors.map((m) => [m.pubkey, m])))
  const updates = $derived({
    relays,
    monitors: monitors.split(',').filter(Boolean),
    names: Object.fromEntries(
      (got?.snap.monitors ?? []).flatMap((m) => (m.name ? [[m.pubkey, m.name.slice(0, 60)]] : [])),
    ),
    island: false,
  })
  const note = $derived(complete ? historyNote(got?.snap.meta.provenance?.history) : 'reading history…')
  const path = $derived(target?.ok ? relayPath(target.url, sub)! : '')
  const tabs = $derived(
    target?.ok
      ? RELAY_TABS.map((t) => ({
          href: relayPath(shown, t.sub)!,
          label: t.label,
          ...(t.sub === 'audit' ? { badge: 'opt-in', badgeTitle: 'on demand, in your browser' } : {}),
        }))
      : [],
  )
  const rows = $derived.by((): CheckRow[] => {
    if (!got) return []
    const name = (pk: string) => monitorName(names.get(pk), pk)
    return got.relay.observations
      .map((o) => ({
        ...o,
        name: name(o.monitor),
        href: monitorPath(o.monitor),
        spark: historyView(
          { ...got!.relay, rttSeries: got!.relay.rttSeries?.filter((x) => x.monitor === o.monitor) },
          name,
        ).open?.points,
      }))
      .sort((a, b) => b.at - a.at)
  })
  const facts = $derived.by((): [string, string | null][] => {
    if (!relay)
      return [
        ['country', patch?.cc ?? null],
        ['network', patch?.network ?? null],
      ]
    return [
      ['country', relay.country ? `${relay.country}${relay.cc ? ` (${relay.cc})` : ''}` : relay.cc],
      ['coordinates', relay.geo ? `${relay.geo[0].toFixed(3)}, ${relay.geo[1].toFixed(3)}` : null],
      ['isp', relay.isp],
      ['as', relay.asn],
      ['network', relay.network],
    ]
  })

  // API and CVM give current values, without the individual signed reports and history.
  const vitals = $derived.by((): [string, string | number | null | undefined][] => {
    if (patch)
      return [
        ['open ms', patch.rtt?.open],
        ['read ms', patch.rtt?.read],
        ['write ms', patch.rtt?.write],
        ['monitors', patch.seenBy],
        ['nips', patch.nips?.length],
        ['last seen', patch.lastSeen ? ago(patch.lastSeen * 1000, now, timeMode()) : null],
      ]
    if (local)
      return [
        ['local status', local.outcome],
        ['open ms', local.open],
        ['read ms', local.read],
        ['events/h', local.events],
        ['checked', ago(local.at, now, timeMode())],
      ]
    return []
  })

  // Keep the address and its actions available even if the live sources have no report.
  $effect(() => {
    if (!target?.ok) return
    if (none) onnone()
    else onfound()
  })
  $effect(() => {
    if (answer || local) document.title = document.title.replace(/^.*(?= · )/, () => shown)
  })

  /** /relays/_/?url=… becomes the relay's own address; a reload or a shared link then opens the relay itself. */
  function ownAddress(canonical: string, params: URLSearchParams) {
    params.delete('url')
    params.delete('relay')
    const q = params.toString()
    history.replaceState(history.state, '', `${canonical}${q ? `?${q}` : ''}${location.hash}`)
  }

  onMount(() => {
    const params = new URLSearchParams(location.search)
    const asUrl = params.get('url')
    const fromQuery = params.get('relay')
    const asked =
      asUrl && /^wss?:\/\//i.test(asUrl)
        ? (relayPath(asUrl) ?? '/relays/_/invalid')
        : fromQuery && fromQuery.startsWith('/relays/')
          ? fromQuery
          : location.pathname
    const t = resolveFallback(asked)
    target = t
    if (!t.ok) return
    const last = asked.split('/').filter(Boolean).pop() ?? ''
    sub =
      RELAY_TABS.find((x) => x.sub && x.sub === last && relayPath(t.url, x.sub) !== t.canonicalPath)?.sub ??
      ''
    if (asUrl || fromQuery) ownAddress(relayPath(t.url, sub)!, params)

    const url = t.url
    relays = (TEST_OVERRIDES && testRelayOverride(location.search)) || relaysOf(live)
    const p = prefs()
    const sourceKeys = [
      'table.live',
      'sources.enabled',
      'sources.order',
      'sources.failover',
      'monitors.selected',
      'nip66.freshness',
    ] as const
    let blocked: boolean | undefined
    let active: AbortController | undefined
    let requestedLocal = false

    function cancelLookup() {
      active?.abort()
      // A check can still be waiting for the account's blocklist before its dialog opens.
      if (requestedLocal && !$localMonitor.outage) localMonitor.useFallback(false)
      requestedLocal = false
    }

    async function refresh() {
      cancelLookup()
      const controller = new AbortController()
      active = controller
      const { signal } = controller
      answer = null
      complete = false
      fetchInfo = false
      if (blocked || !p.get('table.live')) {
        kept.delete(url)
        complete = true
        return
      }
      const scope = JSON.stringify([restBase, cvm, relays, indexers, ...sourceKeys.map((k) => p.get(k))])
      const before = kept.get(url)
      if (before?.scope === scope && Date.now() - before.at < KEEP_MS) {
        answer = before.answer
        complete = true
        now = Date.now()
        return
      }
      const out = await runStateChain({
        relay: url,
        restBase,
        cvm,
        signal,
        order: p.get('sources.order') as string[],
        failover: p.get('sources.failover') !== false,
        enabled: p.get('sources.enabled') as string[],
        log: healthLog(),
        nip66: async () => {
          if (signal.aborted || !relays.length) return []
          const result = await lookupRelay(
            {
              pool: getRuntime().pool as unknown as LookupPool,
              relays,
              indexers: relaysOf(indexers),
              url,
              monitors: liveAuthors(p.get('monitors.selected'), monitors.split(',').filter(Boolean)),
              multiplier: p.get('nip66.freshness') as number,
              verify: verifyEvent,
              signal,
            },
            (data) => {
              if (signal.aborted) return
              answer = { via: 'nip-66', data }
              now = Date.now()
            },
          )
          return result ? [result.relay] : []
        },
      })
      if (signal.aborted) return
      const data = out.patches[0]
      if (data && (out.source === 'rest' || out.source === 'cvm'))
        answer = { via: out.source === 'rest' ? 'api' : 'cvm', data }
      if (answer) kept.set(url, { at: Date.now(), scope, answer })
      else if (out.source === 'local') {
        requestedLocal = true
        localMonitor.check(url, false, out.confirmLocal)
      }
      complete = true
      now = Date.now()
    }
    const off = p.subscribe((_, keys) => {
      if (sourceKeys.some((k) => keys.includes(k))) void refresh()
    })
    const stop = localMonitor.subscribe((state) => {
      const next = state.blocked.has(url)
      if (next === blocked) return
      blocked = next
      void refresh()
    })
    return () => {
      stop()
      off()
      cancelLookup()
    }
  })
</script>

<div
  class="fallback-live"
  data-fallback={target ? (target.ok ? 'ok' : target.reason) : 'pending'}
  data-phase={none ? 'none' : complete && (answer || local) ? 'complete' : answer ? 'found' : 'looking'}
>
  {#if target && !target.ok}
    <nav class="crumb" aria-label="breadcrumb"><a href="/relays/">relays</a></nav>
    <div class="empty panel">
      <h1 class="px-h2">
        {target.reason === 'blocked'
          ? 'local and private relays are not looked up'
          : target.reason === 'invalid'
            ? "that isn't a valid relay address"
            : 'no relay was given'}
      </h1>
      <div class="row"><a class="btn ghost" href="/relays/">back to relays</a></div>
    </div>
  {:else}
    {#if !none}
      <nav class="crumb" aria-label="breadcrumb">
        <a href="/relays/">relays</a>{#if host}<span class="sep" aria-hidden="true">/</span><span
            aria-current="page">{text(host, 200)}</span
          >{/if}
      </nav>
    {/if}
    <header class="relay-hero">
      {#if !none}
        <div class="hero-line">
          {#if shown}<RelayIdent url={shown} cls="avatar" />{/if}
          <h1
            class={['ellipsis', 'rc', host.length > 22 ? 'px-h2' : 'px-h1']}
            title={host}
            style={`--rc-h: ${tint.h}; --rc-j: ${tint.j.toFixed(3)}`}
          >
            {host ? text(host, 200) : 'relay'}
          </h1>
          {#if relay && hero}
            <span class="hero-facts">
              <span class={`state ${relay.state} big`}>{relay.state}</span>
              <span class="px-h2">{fmtN(relay.rtt.open)}<span class="unit"> ms</span></span>
              {#if hero.software}<a class="muted" href={hero.software.href}>{text(hero.software.label, 80)}</a
                >{/if}
            </span>
          {:else if patch}
            <span class="hero-facts">
              {#if patch.state}<span class={['state', patch.state, 'big']}>{patch.state}</span>{/if}
              {#if patch.rtt?.open != null}<span class="px-h2"
                  >{fmtN(patch.rtt.open)}<span class="unit"> ms</span></span
                >{/if}
              {#if patch.software?.family}<span class="muted">{text(patch.software.family, 80)}</span>{/if}
            </span>
          {/if}
        </div>
      {/if}
      {#if shown}
        <div class="hero-sub">
          <code class="relay-url">{text(shown, 200)}</code>
          <button type="button" class="copy" data-copy={shown} aria-label="copy relay url"
            ><UiIcon name="copy" />copy</button
          >
          {#if hero}
            <span class="faint">·</span><span>{text(hero.place, 160)}</span>
            <span class="faint">·</span><span
              >op: {#if hero.operator}<a href={hero.operator.href}>{text(hero.operator.label, 80)}</a
                >{:else}<span class="muted">unknown</span>{/if}</span
            >
            <span class="faint">·</span><span>reported by {hero.reported} of {hero.monitors} monitors</span>
          {/if}
          {#if answer}<span class="muted">via {answer.via}</span>{/if}
        </div>
        <LocalAction url={shown} />
      {/if}
    </header>
    {#if answer || (complete && local)}
      <Tabs
        {tabs}
        current={path}
        label="relay sections"
        end={hero?.operator
          ? { href: hero.operator.href, label: 'operator' }
          : { label: 'operator unknown', title: 'no operator pubkey in NIP-11 or NIP-66' }}
      />
      <section class="relay-body" data-relay-tab={sub || 'overview'}>
        {#if sub === 'checks'}
          <div class="section-head"><h2 class="px-label">reports · one per monitor</h2></div>
          {#if relay || local}
            <div class="table-wrap" data-checks-live={relay ? 'on' : 'off'}>
              {#key complete}<Checks
                  url={shown}
                  network={relay?.network ?? patch?.network ?? ''}
                  initial={rows}
                  relays={relay ? relays : []}
                />{/key}
            </div>
          {:else}
            <p class="muted">this source has no individual monitor reports.</p>
          {/if}
        {:else if sub === 'info'}
          {#if canConnect && !fetchInfo}
            <div class="row">
              <button type="button" class="btn xs" onclick={() => (fetchInfo = true)}
                >fetch live document</button
              >
              <span class="muted">this connects directly to the relay and shares your IP address.</span>
            </div>
          {/if}
          {#key fetchInfo}
            <Nip11Live
              url={shown}
              phase={fetchInfo && canConnect ? 'loading' : 'static'}
              known={{
                name: relay?.name ?? null,
                description: relay?.description ?? null,
                contact: relay?.contact ?? null,
                software: relay?.software.url ?? null,
                version: relay?.software.version ?? patch?.software?.version ?? null,
                nips: relay?.nips ?? patch?.nips ?? [],
              }}
              requirements={relay?.requirements ?? patch?.requirements}
            />
          {/key}
        {:else if sub === 'audit'}
          {#if canConnect}
            <Audit url={shown} supportedNips={relay?.nips ?? patch?.nips ?? []} />
          {:else}
            <p class="muted">direct checks are unavailable for this address.</p>
          {/if}
        {:else if sub === 'geo'}
          <section class="panel">
            <div class="panel-head"><h2 class="px-label">location</h2></div>
            <dl class="kv">
              {#each facts as [k, v] (k)}<dt>{k}</dt>
                <dd>
                  {#if v}{text(v, 160)}{:else}<span class="faint">—</span>{/if}
                </dd>{/each}
            </dl>
          </section>
        {:else if sub === 'updates'}
          {#key relays}
            <Updates
              url={shown}
              mode="page"
              relays={updates.relays}
              monitors={updates.monitors}
              names={updates.names}
              version={relay?.software.version ?? patch?.software?.version ?? null}
              nips={(relay?.nips ?? patch?.nips ?? []).length}
            />
          {/key}
        {:else if relay && got}
          <Overview {relay} snap={got.snap} {note} {now} {updates} />
        {:else}
          <div class="vitals">
            {#each vitals as [k, v] (k)}
              <div class="tile">
                <div class="px-label kv-label">{k}</div>
                <div class="px-kpi">{v ?? '—'}</div>
              </div>
            {/each}
          </div>
          {#if canConnect}
            <div class="section">
              {#key relays}<Updates
                  url={shown}
                  relays={updates.relays}
                  monitors={updates.monitors}
                  names={updates.names}
                />{/key}
            </div>
          {/if}
        {/if}
      </section>
    {:else if !complete}
      <p class="muted" role="status">loading relay…</p>
      <div class="vitals" aria-hidden="true">
        {#each [0, 1, 2, 3, 4, 5] as i (i)}<div class="tile skeleton">
            <div class="px-label">·</div>
            <div class="sk-bar"></div>
          </div>{/each}
      </div>
    {/if}
  {/if}
</div>
