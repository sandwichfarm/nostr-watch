<script lang="ts">
  // M8.1: per-monitor checks for one relay, refreshed live from NIP-66 30166 reports via the shared runtime.
  // Renders the same table as the static page (no layout shift on mount). Changed rows flash like the old
  // site (motion/flash.ts) and hold their position while flashing; the sort applies once the flash ends.
  import { localMonitor, localResult } from '../../local/monitor.ts'
  import { onMount, tick } from 'svelte'
  import Sparkline from '../../ui/Sparkline.svelte'
  import { createFlasher, FLASH_MS, type FlashMode } from '../../motion/flash.ts'
  import { prefs } from '../../prefs/store.ts'
  import { getRuntime } from '../../runtime/store.ts'
  import { monitorPath } from '../../seo/routes.ts'
  import { mergeChecks, sortChecks, startChecksLive, type CheckKey, type CheckRow } from './checks-model.ts'
  import { ago, num } from '../../domain/format.ts'
  import { numMode, timeMode } from '../../prefs/modes.svelte.ts'

  let {
    url,
    network = '',
    initial,
    relays,
    now = Date.now(),
  }: { url: string; network?: string; initial: CheckRow[]; relays: string[]; now?: number } = $props()

  // svelte-ignore state_referenced_locally
  let rows: CheckRow[] = $state(initial)
  // null: the order the page gives (newest report first, as the mockup); a header click sorts
  let sort = $state<{ key: CheckKey; desc: boolean } | null>(null)
  let frozen = $state<string[] | null>(null) // display order held while rows flash
  let open = $state<string | null>(null) // the monitor whose kept report is expanded
  let tbody: HTMLTableSectionElement | undefined = $state()

  const local = $derived(localResult($localMonitor, url))
  const sorted = $derived(sort ? sortChecks(rows, sort.key, sort.desc) : rows)
  const shown = $derived.by(() => {
    if (!frozen) return sorted
    const by = new Map(rows.map((r) => [r.monitor, r]))
    const held = frozen.map((m) => by.get(m)).filter((r): r is CheckRow => !!r)
    return [...held, ...rows.filter((r) => !frozen!.includes(r.monitor))]
  })

  const clock = (t: number) => `${new Date(t * 1000).toISOString().replace('T', ' ').slice(0, 16)} utc`
  const msText = (v: number | null) => (v == null ? '—' : num(v, numMode()))
  const cols: { key: CheckKey; label: string }[] = [
    { key: 'open', label: 'open' },
    { key: 'read', label: 'read' },
    { key: 'write', label: 'write' },
  ]
  const ariaSort = (k: CheckKey) => (sort?.key === k ? (sort.desc ? 'descending' : 'ascending') : undefined)
  const setSort = (k: CheckKey) => {
    if (frozen) return // the order is held during a flash; a click re-sorts once it ends
    sort = { key: k, desc: sort?.key === k ? !sort.desc : k === 'at' }
  }
  /** What the snapshot keeps of a report: the monitor, its time and its RTT tags (not the signed event). */
  const kept = (o: CheckRow) =>
    JSON.stringify(
      {
        kind: 30166,
        pubkey: o.monitor,
        created_at: o.at,
        tags: [
          ['d', url],
          ...(['open', 'read', 'write'] as const)
            .filter((k) => o[k] != null)
            .map((k) => [`rtt-${k}`, String(o[k])]),
          ...(network ? [['n', network]] : []),
        ],
      },
      null,
      1,
    )
  const toggle = (e: Event, m: string) => {
    if ((e.target as HTMLElement).closest('a, button')) return
    open = open === m ? null : m
  }
  const onKey = (e: KeyboardEvent, m: string) => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    e.preventDefault()
    toggle(e, m)
  }

  onMount(() => {
    if (!relays.length || prefs().get('table.live') === false) return
    if (!(prefs().get('sources.enabled') as string[]).includes('nip66')) return
    const flasher = createFlasher({
      mode: () => (document.documentElement.dataset.motion as FlashMode) || 'full',
      enabled: () => prefs().get('motion.flash') !== 'off',
    })
    let release: ReturnType<typeof setTimeout> | undefined
    // readiness signal (data-checks-ready): the live subscription is issued on this mounted instance
    const host = tbody?.closest<HTMLElement>('[data-checks-island]')
    const stop = startChecksLive(
      getRuntime(),
      relays,
      url,
      async (live) => {
        const { rows: next, changed } = mergeChecks(rows, live, (m) => ({
          name: m.slice(0, 12),
          href: monitorPath(m),
        }))
        if (!changed.size) return
        frozen ??= shown.map((r) => r.monitor)
        rows = next
        await tick()
        for (const [m, keys] of changed) {
          const tr = tbody?.querySelector<HTMLElement>(`tr[data-monitor="${CSS.escape(m)}"]`)
          if (!tr) continue
          const cells = keys
            .map((k) => tr.querySelector<HTMLElement>(`[data-col="${k}"]`))
            .filter((c): c is HTMLElement => !!c)
          flasher.flash(tr, cells)
        }
        clearTimeout(release)
        release = setTimeout(() => (frozen = null), FLASH_MS + 50)
      },
      undefined,
      () => host && (host.dataset.checksReady = 'on'),
    )
    return () => {
      if (host) delete host.dataset.checksReady
      clearTimeout(release)
      stop()
    }
  })
</script>

<table class="dt" aria-label="reports per monitor">
  <thead>
    <tr>
      <th scope="col" aria-sort={ariaSort('monitor')}
        ><button type="button" class="sort" onclick={() => setSort('monitor')}>monitor</button></th
      >
      {#each cols as c (c.key)}
        <th scope="col" class="num" aria-sort={ariaSort(c.key)}
          ><button type="button" class="sort" onclick={() => setSort(c.key)}>{c.label}</button></th
        >
      {/each}
      <th scope="col">network</th>
      <th scope="col">nip-11</th>
      <th scope="col">geohash</th>
      <th scope="col" aria-sort={ariaSort('at')}
        ><button type="button" class="sort" onclick={() => setSort('at')}>reported</button></th
      >
      <th scope="col">24h open</th>
    </tr>
  </thead>
  <tbody bind:this={tbody}>
    {#if local}
      <tr data-local-result>
        <td><a href="/monitors/local/">local tests</a> <span class="badge">{local.outcome}</span></td>
        <td class="num">{msText(local.open)}</td>
        <td class="num">{msText(local.read)}</td>
        <td class="num">—</td><td>clearnet</td><td>—</td><td>—</td>
        <td class="muted">{ago(local.at, Date.now(), timeMode())}</td>
        <td>—</td>
      </tr>
    {/if}
    {#each shown as o (o.monitor)}
      <tr
        class="clickable"
        data-monitor={o.monitor}
        tabindex="0"
        onclick={(e) => toggle(e, o.monitor)}
        onkeydown={(e) => onKey(e, o.monitor)}
      >
        <td data-col="monitor">
          {#if o.href}<a href={o.href}>{o.name}</a>{:else}{o.name}{/if}
        </td>
        <td class="num" data-col="open">{msText(o.open)}</td>
        <td class="num" data-col="read">{msText(o.read)}</td>
        <td class="num" data-col="write">{msText(o.write)}</td>
        <td>{network || '—'}</td>
        <td>—</td>
        <td>—</td>
        <td class="muted" data-col="at" title={clock(o.at)}>{ago(o.at * 1000, now, timeMode())}</td>
        <td
          >{#if o.spark && o.spark.length > 1}<Sparkline
              values={o.spark}
              width={80}
              height={16}
              label={`open rtt over 24 h, ${o.spark.length} checks`}
            />{:else}<span class="faint" title="this monitor publishes no rtt history (nip-66 kind 1066)"
              >—</span
            >{/if}</td
        >
      </tr>
      <tr class="raw-row" hidden={open !== o.monitor}>
        <td colspan="9">
          <!-- svelte-ignore a11y_no_noninteractive_tabindex (a scrollable region must take keyboard focus: axe scrollable-region-focusable) -->
          <pre class="raw" tabindex="0" aria-label="the report as kept in the snapshot">{kept(o)}</pre></td
        >
      </tr>
    {/each}
  </tbody>
</table>

<style>
  .sort {
    all: unset;
    cursor: pointer;
  }
  .sort:focus-visible {
    outline: 2px solid currentColor;
    outline-offset: 2px;
  }
</style>
