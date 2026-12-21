<script lang="ts">
  // /compare/: up to four relays side by side, one column each and one row per field. The relays are the address's
  // `r` values, read here through the relay-path codec; removing or adding one rewrites the address in place, so Back
  // leaves the comparison in one step.
  import { onMount, tick } from 'svelte'
  import { SvelteMap } from 'svelte/reactivity'
  import RelayIdent from '../../ui/RelayIdent.svelte'
  import StateDot from '../../ui/StateDot.svelte'
  import UiIcon from '../../ui/UiIcon.svelte'
  import UptimeStrip from '../../ui/UptimeStrip.svelte'
  import { ago, num, text } from '../../domain/format.ts'
  import { relayPath } from '../../domain/relay-path.ts'
  import { localMonitor, localResult } from '../../local/monitor.ts'
  import { numMode, timeMode } from '../../prefs/modes.svelte.ts'
  import { relayKey, type RelayPatch } from '../../sources/contract.ts'
  import type { RelayRow } from '../../table/row.ts'
  import RelayActions from '../../ui/RelayActions.svelte'
  import {
    currentPatches,
    liveRelay,
    pageReadings,
    patched,
    tableRows,
    type CompareSources,
    type Looked,
  } from './load.ts'
  import {
    MAX_COMPARE,
    PLACE_FIELDS,
    TEXT_FIELDS,
    bestOf,
    diffOf,
    parseCompare,
    splitNips,
    tracePath,
    typedRelay,
    withRelays,
    type CompareField,
    type Diff,
    type Readings,
  } from './model.ts'

  let { sources }: { sources: CompareSources } = $props()

  type Found = {
    phase: 'loading' | 'found' | 'none'
    row: RelayRow | null
    readings: Readings | null
    /** history is still being read */
    reading: boolean
  }
  const BLANK: Found = { phase: 'loading', row: null, readings: null, reading: true }

  // the island mounts in the browser only, so the address is known from the first render
  const asked = parseCompare(location.search)
  let urls = $state(asked.urls)
  const got = new SvelteMap<string, Found>()
  let table = $state.raw<Map<string, RelayRow>>(new Map())
  let now = $state(Date.now())
  let typed = $state('')
  let typedError = $state('')
  let said = $state('')
  let input: HTMLInputElement | undefined = $state()
  let alive = true
  let rowsIn: Promise<void> = Promise.resolve()
  let patches = new Map<string, RelayPatch>()

  const left = [
    asked.invalid &&
      `${asked.invalid} ${asked.invalid === 1 ? "address isn't a valid relay address" : "addresses aren't valid relay addresses"}`,
    asked.blocked &&
      `${asked.blocked} local or private ${asked.blocked === 1 ? 'relay is' : 'relays are'} never looked up`,
    asked.over && `${asked.over} more than the ${MAX_COMPARE} a comparison holds`,
  ].filter(Boolean)

  const cols = $derived(
    urls.map((url) => ({
      url,
      host: text(url.replace(/^wss?:\/\//, ''), 200),
      ...(got.get(url) ?? BLANK),
    })),
  )
  const rows = $derived(cols.map((c) => (c.phase === 'found' ? c.row : null)))
  const nips = $derived(splitNips(rows.map((r) => r?.nips ?? null)))
  const hasReadings = $derived(cols.some((c) => c.readings))
  const reading = $derived(cols.some((c) => c.phase !== 'none' && c.reading))
  const ceiling = $derived(Math.max(0, ...cols.flatMap((c) => c.readings?.points ?? [])))
  const loading = $derived(cols.filter((c) => c.phase === 'loading').length)
  const none = $derived(cols.filter((c) => c.phase === 'none').length)
  const status = $derived(
    !urls.length
      ? ''
      : loading
        ? `loading ${loading} ${loading === 1 ? 'relay' : 'relays'}…`
        : [`${urls.length - none} of ${urls.length} relays found`, none && `${none} not found`]
            .filter(Boolean)
            .join(' · '),
  )
  const known = (f: (r: RelayRow) => string | null) => rows.map((r) => (r ? f(r) : null))
  const ms = (v: number | null) => (v == null ? null : `${num(v, numMode())} ms`)
  const seen = (r: RelayRow) => (r.lastSeen ? ago(r.lastSeen * 1000, now, timeMode()) : null)
  const pct = (r: RelayRow) => (r.uptime30d == null ? null : `${r.uptime30d.toFixed(1)}%`)
  const nipDiff = $derived.by((): Diff => {
    const lists = nips.filter((n) => n != null)
    return lists.length < 2 ? null : lists.some((n) => n.has.length || n.lacks.length) ? 'differs' : 'same'
  })
  /** suggestions for what is typed: listed relays that aren't compared yet */
  const hints = $derived.by(() => {
    const t = typed.trim().toLowerCase()
    if (t.length < 2) return []
    const used = new Set(urls.map(relayKey))
    const out: RelayRow[] = []
    for (const [k, r] of table) {
      if (r.host.includes(t) && !used.has(k) && out.push(r) === 6) break
    }
    return out
  })

  const patch = (url: string, p: Partial<Found>) => {
    if (alive && urls.includes(url)) got.set(url, { ...(got.get(url) ?? BLANK), ...p })
  }
  const show = (url: string, r: Looked, reading: boolean) =>
    patch(url, { phase: 'found', row: r.row, readings: r.readings, reading })

  async function load(url: string) {
    got.set(url, BLANK)
    await rowsIn // a relay added before the table's rows are in waits for them
    const key = relayKey(url)
    const row = table.get(key)
    if (!row) {
      const r = await liveRelay(url, sources, (x) => show(url, x, true)).catch(() => null)
      if (r) show(url, r, false)
      else patch(url, { phase: got.get(url)?.row ? 'found' : 'none', reading: false })
      return
    }
    patch(url, { phase: 'found', row: patched(row, patches.get(key)) })
    const own = await pageReadings(url)
    if (own) patch(url, { readings: own })
    if (own && row.uptime30d != null) return patch(url, { reading: false })
    // the table has no history for it: read it live, as the relay's own page does; the other values stay the table's
    const live = await liveRelay(url, sources).catch(() => null)
    const cur = got.get(url)?.row
    patch(url, {
      reading: false,
      readings: own ?? live?.readings ?? null,
      ...(cur && cur.uptime30d == null && live
        ? { row: { ...cur, uptime30d: live.row.uptime30d, uptimeDays: live.row.uptimeDays } }
        : {}),
    })
  }

  function address() {
    history.replaceState(
      history.state,
      '',
      `${location.pathname}${withRelays(location.search, urls)}${location.hash}`,
    )
    const names = urls.map((u) => text(u.replace(/^wss?:\/\//, ''), 80)).join(' vs ')
    document.title = document.title.replace(/^.*(?= · )/, () =>
      names ? `compare ${names}` : 'Compare relays',
    )
  }

  async function remove(url: string) {
    const i = urls.indexOf(url)
    urls = urls.filter((u) => u !== url)
    got.delete(url)
    said = `${url} removed`
    address()
    await tick()
    // focus stays in the comparison: the column that took its place, else the add field
    const next = document.querySelectorAll<HTMLElement>('[data-compare-remove]')
    ;(next[Math.min(i, next.length - 1)] ?? input)?.focus()
  }

  async function add(url: string) {
    if (urls.some((u) => relayKey(u) === relayKey(url)))
      return void (typedError = 'already in the comparison')
    if (urls.length >= MAX_COMPARE) return
    urls = [...urls, url]
    typed = ''
    typedError = ''
    said = `${url} added`
    address()
    void load(url)
    await tick()
    if (input) input.focus()
    else document.querySelector<HTMLElement>('[data-compare-table]')?.focus()
  }

  function submit(e: SubmitEvent) {
    e.preventDefault()
    const r = typedRelay(typed, [...table.values()])
    if ('url' in r) void add(r.url)
    else
      typedError =
        r.error === 'blocked'
          ? 'local and private relays are not looked up'
          : r.error === 'empty'
            ? 'type a relay address first'
            : "that isn't a valid relay address"
  }

  onMount(() => {
    address()
    const clock = setInterval(() => (now = Date.now()), 30_000)
    rowsIn = tableRows(sources).then((t) => {
      table = t
    })
    for (const u of urls) void load(u)
    void (async () => {
      await rowsIn
      if (!alive) return
      patches = await currentPatches(sources).catch(() => new Map<string, RelayPatch>())
      if (!alive) return
      for (const u of urls) {
        const row = got.get(u)?.row
        const p = table.has(relayKey(u)) ? patches.get(relayKey(u)) : undefined
        if (row && p) patch(u, { row: patched(row, p) })
      }
      now = Date.now()
    })()
    return () => {
      alive = false
      clearInterval(clock)
    }
  })
</script>

{#snippet name(label: string, diff: Diff = null, unit = '')}
  <th scope="row"
    ><span class="cmp-name"
      >{label}{#if unit}<span class="muted">{` ${unit}`}</span>{/if}</span
    >
    {#if diff}<span class={['cmp-diff', diff]} data-diff={diff}
        ><span aria-hidden="true">{diff === 'differs' ? '≠' : '='}</span> {diff}</span
      >{/if}</th
  >
{/snippet}

{#snippet empty(phase: Found['phase'], why = 'no source has this')}
  {#if phase === 'loading'}<span class="muted" aria-hidden="true">…</span><span class="sr-only">loading</span
    >{:else}<span class="muted" title={phase === 'none' ? 'relay not found' : why}>—</span>{/if}
{/snippet}

{#snippet field(f: CompareField)}
  {@const values = known(f.get)}
  {@const diff = diffOf(values)}
  <tr data-field={f.key} class={{ differs: diff === 'differs' }}>
    {@render name(f.label, diff)}
    {#each cols as c, i (c.url)}
      <td
        >{#if values[i] != null}{text(values[i], 120)}{:else}{@render empty(c.phase)}{/if}</td
      >
    {/each}
  </tr>
{/snippet}

{#snippet timing(key: 'open' | 'read')}
  {@const raw = rows.map((r) => r?.rtt[key] ?? null)}
  {@const diff = diffOf(raw.map(ms))}
  {@const best = bestOf(raw, 'min')}
  <tr data-field={key} class={{ differs: diff === 'differs' }}>
    {@render name(key, diff)}
    {#each cols as c, i (c.url)}
      <td class="figure"
        >{#if raw[i] != null}{ms(raw[i])}{#if best === i}<span class="cmp-best">fastest</span
            >{/if}{:else}{@render empty(c.phase, 'no monitor reported this')}{/if}</td
      >
    {/each}
  </tr>
{/snippet}

{#snippet nipList(label: string, list: number[], cls = '')}
  {#if list.length}<div class={['cmp-nips', cls]}>
      <span class="muted">{label}</span>
      {#each list as n (n)}<span class="cmp-nip">{n}</span>{/each}
    </div>{/if}
{/snippet}

<div class="cmp" data-compare={loading ? 'loading' : reading ? 'reading' : 'ready'}>
  {#if left.length}<div class="notice info">
      <div>
        <div class="t">left out of this comparison</div>
        <div class="d">{left.join(' · ')}</div>
      </div>
    </div>{/if}

  <div class="cmp-bar">
    {#if urls.length < MAX_COMPARE}
      <form class="cmp-add" onsubmit={submit}>
        <input
          class="in cmp-field"
          bind:this={input}
          bind:value={typed}
          oninput={() => (typedError = '')}
          type="text"
          inputmode="url"
          maxlength="300"
          autocomplete="off"
          autocapitalize="none"
          spellcheck="false"
          placeholder="relay address or host…"
          aria-label="relay to add"
          aria-invalid={typedError ? 'true' : undefined}
          aria-describedby="cmp-error"
        />
        <button class="btn">add relay</button>
      </form>
    {:else}<span class="muted">{MAX_COMPARE} relays is the most a comparison holds</span>{/if}
    <span class="muted cmp-status" role="status">{status}</span>
    <span class="sr-only" aria-live="polite">{said}</span>
  </div>
  <p id="cmp-error" class="cmp-error" role="alert">{typedError}</p>
  {#if hints.length}
    <div class="chips cmp-hints" role="group" aria-label="matching relays">
      {#each hints as h (h.url)}<button type="button" class="chip" onclick={() => add(h.url)}
          >{text(h.host, 80)}</button
        >{/each}
    </div>
  {/if}

  {#if !urls.length}
    <div class="empty panel" data-compare-empty>
      <h2 class="px-h2">no relays to compare yet</h2>
      <p>select up to {MAX_COMPARE} relays in the relays table and press compare, or add them above.</p>
      <a class="btn" href="/relays/">choose from the relays table</a>
    </div>
  {:else}
    <!-- a scroll region needs to be reachable by keyboard -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="table-wrap" role="region" aria-label="relay comparison" tabindex="0" data-compare-table>
      <table class="cmp-table">
        <thead>
          <tr>
            <td class="corner"><span class="sr-only">field</span></td>
            {#each cols as c (c.url)}
              <th scope="col" data-relay={c.url}>
                <div class="cmp-head">
                  <RelayIdent url={/^wss?:\/\/[^/]+$/.test(c.url) ? `${c.url}/` : c.url} />
                  <a href={relayPath(c.url)} title={c.host}>{c.host}</a>
                  <button
                    type="button"
                    class="iconbtn"
                    aria-label={`remove ${c.host}`}
                    data-compare-remove
                    onclick={() => remove(c.url)}><UiIcon name="x" /></button
                  >
                </div>
                <RelayActions url={c.url} label />
              </th>
            {/each}
          </tr>
        </thead>
        <tbody>
          {#if rows}
            {@const states = known((r) => r.state)}
            {@const diff = diffOf(states)}
            <tr data-field="state" class={{ differs: diff === 'differs' }}>
              {@render name('state', diff)}
              {#each cols as c, i (c.url)}
                {@const local = localResult($localMonitor, c.url)}
                <td>
                  {#if rows[i]}
                    <StateDot state={rows[i].state} />
                  {:else if c.phase === 'none' && local}
                    <span class="muted">no published state</span>
                  {:else if c.phase === 'none'}
                    <strong>not found</strong>
                    <span class="muted cmp-why">no monitor reports it</span>
                  {:else}
                    <span class="muted">loading…</span>
                  {/if}
                  {#if local}
                    <span class="muted cmp-why" data-local-result>
                      checked by <a href="/monitors/local/">local tests</a> · {local.outcome}
                    </span>
                  {/if}
                </td>
              {/each}
            </tr>
          {/if}
          {@render timing('open')}
          {@render timing('read')}
          {#if rows}
            {@const diff = diffOf(known(pct))}
            {@const best = bestOf(
              rows.map((r) => r?.uptime30d ?? null),
              'max',
            )}
            <tr data-field="uptime" class={{ differs: diff === 'differs' }}>
              {@render name('uptime', diff, '30 d')}
              {#each cols as c, i (c.url)}
                {@const r = rows[i]}
                <td class="figure"
                  >{#if r && pct(r)}{pct(r)}{#if best === i}<span class="cmp-best">highest</span
                      >{/if}{#if r.uptimeDays?.length}<UptimeStrip
                        days={r.uptimeDays}
                        small
                      />{/if}{:else}{@render empty(
                      c.phase === 'found' && c.reading ? 'loading' : c.phase,
                      'no monitor publishes history for this relay',
                    )}{/if}</td
                >
              {/each}
            </tr>
          {/if}
          {#if hasReadings}
            <tr data-field="readings">
              <th scope="row"
                ><span class="cmp-name">open over time</span>
                <span class="muted cmp-why">same scale, 0 to {ms(ceiling)}</span></th
              >
              {#each cols as c (c.url)}
                <td
                  >{#if c.readings}
                    {@const lo = ms(Math.min(...c.readings.points))}
                    {@const hi = ms(Math.max(...c.readings.points))}
                    <svg
                      class="spark"
                      viewBox="0 0 160 40"
                      preserveAspectRatio="none"
                      role="img"
                      aria-label={`open readings over ${c.readings.hours} hours, ${lo} to ${hi}`}
                      ><path d={tracePath(c.readings.points, ceiling, 160, 40)} /></svg
                    >
                    <span class="muted cmp-why">{lo} to {hi} · {c.readings.hours} h</span>
                  {:else}{@render empty(
                      c.phase === 'found' && c.reading ? 'loading' : c.phase,
                      'no monitor publishes readings for this relay',
                    )}{/if}</td
                >
              {/each}
            </tr>
          {/if}
          {#each TEXT_FIELDS as f (f.key)}{@render field(f)}{/each}
          <tr data-field="nips" class={{ differs: nipDiff === 'differs' }}>
            {@render name('nips', nipDiff)}
            {#each cols as c, i (c.url)}
              {@const n = nips[i]}
              <td class="nips"
                >{#if n}
                  {@render nipList('shared', n.shared)}
                  {@render nipList(nipDiff ? 'also has' : 'has', n.has, 'has')}
                  {@render nipList('lacks', n.lacks, 'lacks')}
                {:else}{@render empty(c.phase, 'no nip list reported')}{/if}</td
              >
            {/each}
          </tr>
          {#each PLACE_FIELDS as f (f.key)}{@render field(f)}{/each}
          {@render field({ key: 'last', label: 'last seen', get: seen })}
        </tbody>
      </table>
    </div>
    {#if urls.length === 1}<p class="muted">add another relay to see what differs.</p>{/if}
  {/if}
</div>

<style>
  .cmp {
    display: grid;
    gap: var(--sp-2);
    min-width: 0;
  }
  .cmp :global(.notice) {
    margin: 0;
  }
  .cmp-bar,
  .cmp-add {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-2);
  }
  .cmp-field {
    background: var(--surface);
    border-color: var(--border);
    width: 280px;
    max-width: 100%;
  }
  .cmp-error {
    margin: 0;
    color: var(--warn-text);
  }
  .cmp-error:empty {
    display: none;
  }
  /* as wide as its relays need, up to the page; wider than the page, it scrolls under the field names */
  .table-wrap {
    justify-self: start;
    max-width: 100%;
    min-width: 0;
  }
  .table-wrap:focus-visible {
    outline: 2px solid var(--live);
    outline-offset: 2px;
  }
  .cmp-table {
    border-collapse: separate;
    border-spacing: 0;
    font-size: var(--fs-data);
  }
  .cmp-table :is(th, td) {
    padding: 8px 12px;
    border-bottom: 1px solid var(--rule);
    text-align: left;
    vertical-align: top;
    font-weight: 400;
  }
  .cmp-table tbody tr:last-child :is(th, td) {
    border-bottom: 0;
  }
  .cmp-table :is(thead th, tbody td) {
    width: 260px;
    min-width: 180px;
    max-width: 300px;
    overflow-wrap: anywhere;
  }
  .cmp-table :is(.corner, tbody th) {
    position: sticky;
    left: 0;
    z-index: 1;
    width: 130px;
    min-width: 130px;
    background: var(--surface);
    border-right: 1px solid var(--border);
  }
  .cmp-table tr.differs td {
    background: color-mix(in srgb, var(--primary) 6%, var(--surface));
  }
  .cmp-head {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 4px;
  }
  .cmp-head a {
    flex: 1;
    min-width: 0;
    color: var(--fg);
    font-weight: 600;
  }
  .cmp-name,
  .cmp-why,
  .cmp-diff {
    display: block;
  }
  .cmp-why,
  .cmp-diff {
    font-size: 11.5px;
  }
  .cmp-diff {
    color: var(--muted);
  }
  .cmp-diff.differs {
    color: var(--primary-text);
    font-weight: 600;
  }
  .figure {
    font-family: var(--font-num);
    font-variant-numeric: tabular-nums;
  }
  .cmp-best {
    margin-left: 8px;
    color: var(--primary-text);
    font-family: var(--font-ui);
    font-size: 11.5px;
  }
  .cmp-table :global(.uptime.sm) {
    width: 100%;
    max-width: 160px;
    margin-top: 6px;
  }
  .cmp-table .spark {
    display: block;
    width: 100%;
    max-width: 200px;
    height: 40px;
  }
  .cmp-nips {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 8px;
    font-family: var(--font-num);
  }
  .cmp-nips + .cmp-nips {
    margin-top: 6px;
  }
  .cmp-nips > .muted {
    font-family: var(--font-ui);
  }
  .cmp-nips.has .cmp-nip {
    color: var(--primary-text);
    font-weight: 600;
  }
  .cmp-nips.lacks .cmp-nip {
    color: var(--muted);
    text-decoration: line-through;
  }
  @media (max-width: 559px) {
    .cmp-table :is(.corner, tbody th) {
      width: 98px;
      min-width: 98px;
      padding-inline: 8px;
    }
    .cmp-table :is(thead th, tbody td) {
      min-width: 168px;
    }
    .cmp-add {
      width: 100%;
    }
    .cmp-field {
      flex: 1;
      width: auto;
      min-width: 0;
    }
  }
</style>
