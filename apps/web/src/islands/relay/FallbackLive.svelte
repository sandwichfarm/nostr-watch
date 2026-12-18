<script lang="ts" module>
  import type { LiveRelay } from '../../sources/relay-lookup.ts'
  /** answers kept for the visit, so moving between a relay's tabs doesn't look it up again */
  const kept = new Map<string, { at: number; got: LiveRelay }>()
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
  import { text } from '../../domain/format.ts'
  import { historyNote } from '../../domain/home-view.ts'
  import { relayTint } from '../../domain/pastel.ts'
  import { relayPath } from '../../domain/relay-path'
  import { RELAY_TABS, monitorPath, type RelayTab } from '../../seo/routes.ts'
  import { fmtN, heroOf, historyView, monitorName } from '../../layouts/relay-view.ts'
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
   * the relay is looked up live; it then reads like any other relay page. `onnone` fires when no monitor reported it.
   */
  let {
    live = '',
    indexers = '',
    monitors = '',
    onnone = () => {},
  }: { live?: string; indexers?: string; monitors?: string; onnone?: () => void } = $props()

  let target = $state<FallbackTarget | null>(null)
  let sub = $state<RelayTab>('')
  let got = $state.raw<LiveRelay | null>(null)
  let complete = $state(false)
  let none = $state(false)
  let now = $state(Date.now())

  // the site's form of a relay url: a relay at the host's root keeps its trailing slash; one with a path doesn't
  const shown = $derived(
    target?.ok ? (/^wss?:\/\/[^/]+$/i.test(target.url) ? `${target.url}/` : target.url) : '',
  )
  const host = $derived(shown.replace(/^wss?:\/\//, '').replace(/\/$/, ''))
  const relay = $derived(got?.relay ?? null)
  const hero = $derived(got ? heroOf(got.relay, got.snap) : null)
  const tint = $derived(relayTint(shown))
  const names = $derived(new Map(got?.snap.monitors.map((m) => [m.pubkey, m])))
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
    if (!relay) return []
    return [
      ['country', relay.country ? `${relay.country}${relay.cc ? ` (${relay.cc})` : ''}` : relay.cc],
      ['coordinates', relay.geo ? `${relay.geo[0].toFixed(3)}, ${relay.geo[1].toFixed(3)}` : null],
      ['isp', relay.isp],
      ['as', relay.asn],
      ['network', relay.network],
    ]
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

    let alive = true
    const show = (r: LiveRelay) => {
      if (!alive) return
      got = r
      now = Date.now()
      document.title = document.title.replace(/^.*(?= · )/, () => shown)
    }
    const nothing = () => {
      if (!alive) return
      none = true
      onnone()
    }
    const before = kept.get(t.url)
    if (before && Date.now() - before.at < KEEP_MS) {
      show(before.got)
      complete = true
      return () => (alive = false)
    }
    const p = prefs()
    if (!(p.get('sources.enabled') as string[]).includes('nip66')) {
      nothing()
      return
    }
    void (async () => {
      const r = await lookupRelay(
        {
          pool: getRuntime().pool as unknown as LookupPool,
          relays: relaysOf(live),
          indexers: relaysOf(indexers),
          url: t.url,
          monitors: liveAuthors(p.get('monitors.selected'), monitors.split(',').filter(Boolean)),
          multiplier: p.get('nip66.freshness') as number,
          verify: verifyEvent,
        },
        show,
      )
      if (!r) return nothing()
      kept.set(t.url, { at: Date.now(), got: r })
      if (alive) complete = true
    })().catch(() => {
      // no runtime or no pool: there is nothing to show, unless the reports were already in
      if (got) complete = true
      else nothing()
    })
    return () => (alive = false)
  })
</script>

<div
  class="fallback-live"
  data-fallback={target ? (target.ok ? 'ok' : target.reason) : 'pending'}
  data-phase={none ? 'none' : complete ? 'complete' : got ? 'found' : 'looking'}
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
    <nav class="crumb" aria-label="breadcrumb">
      <a href="/relays/">relays</a>{#if host}<span class="sep" aria-hidden="true">/</span><span
          aria-current="page">{text(host, 200)}</span
        >{/if}
    </nav>
    <header class="relay-hero">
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
        {/if}
      </div>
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
        </div>
      {/if}
    </header>
    {#if relay && got}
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
          <div class="table-wrap" data-checks-live="on">
            {#key complete}<Checks
                url={shown}
                network={relay.network}
                initial={rows}
                relays={relaysOf(live)}
              />{/key}
          </div>
        {:else if sub === 'info'}
          <Nip11Live
            url={shown}
            known={{
              name: relay.name,
              description: relay.description,
              contact: relay.contact,
              software: relay.software.url,
              version: relay.software.version,
              nips: relay.nips,
            }}
            requirements={relay.requirements}
          />
        {:else if sub === 'audit'}
          <Audit url={shown} supportedNips={relay.nips} />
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
        {:else}
          <Overview {relay} snap={got.snap} {note} {now} />
        {/if}
      </section>
    {:else}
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
