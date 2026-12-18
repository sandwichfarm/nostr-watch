<script lang="ts">
  import { numMode } from '../../prefs/modes.svelte.ts'
  // The monitors page (mockups js/pages/monitors.js): the .app-head (title, schedule statline, table/map switch;
  // the "in use" note and the hide-inactive toggle, then filter), the monitors table.dt (MonitorsTable) and the map
  // view, which is the monitor-globe napplet (flat) in the mockup's .map panel. Filters, presets, sort and view live in the URL
  // and local presets (the relays table's engine, namespace `monitors`). Rendered at build time for no-JS (`ssr`) and
  // again on mount.
  // Rows never move under the visitor: the order (in use, then activity) is taken once, on mount; live results restyle
  // rows in place; monitors found later wait while the pointer or focus is in the table, then go below the others.
  import { onMount } from 'svelte'
  import { createEngine } from '../../table/engine.ts'
  import { OPS, isGroup, type Group, type Rule } from '../../table/query.ts'
  import { decodeState, encodeState, type TableState } from '../../table/url-state.ts'
  import { createPresets } from '../../table/presets.ts'
  import { monitorsSpec, type MonitorRow } from '../../table/others.ts'
  import { fmtN as fmtNum, monitorState, shortKey, type MonitorState } from '../../domain/monitor-view.ts'
  import { MULTIPLIER, clampMultiplier } from '../../domain/freshness.ts'
  import { liveAuthors, monitorFill, parseFill } from '../../sources/monitors.ts'
  import { initialOrder, insertionQueue, keptRows, judgeTime, relayCount } from './monitors-model.ts'
  // whole numbers in the visitor's digit grouping (preferences › numbers)
  const fmtN = (n: number | null | undefined) => fmtNum(n, numMode())
  import { prefs } from '../../prefs/index.ts'
  import UiIcon from '../../ui/UiIcon.svelte'
  import NappletSlot from '../../napplets/NappletSlot.svelte'
  import MonitorsTable, { type RowInfo } from './MonitorsTable.svelte'

  let {
    rows: given,
    at,
    ssr = false,
    defaults: givenDefaults,
    multiplier: givenMultiplier,
  }: {
    rows: MonitorRow[]
    /** the snapshot's time (unix seconds): schedule state is judged as of it until live reports arrive */
    at: number
    /** the build-time render: marks the no-JS table so the mounted island can replace it */
    ssr?: boolean
    /** the default monitor set (config monitors.defaults); mounted, read from the host's data-monitors */
    defaults?: string[]
    /** the build's freshness multiplier; mounted, the visitor's preference */
    multiplier?: number
  } = $props()

  const HEX = /^[0-9a-f]{64}$/
  const list = (s: string | null | undefined) => (s ?? '').split(',').filter(Boolean)
  // svelte-ignore state_referenced_locally
  const browser = typeof document !== 'undefined' && !ssr
  const host = browser ? document.querySelector<HTMLElement>('[data-table-island-host="monitors"]') : null
  // svelte-ignore state_referenced_locally
  const defaults = givenDefaults ?? list(host?.dataset.monitors)
  /** the monitors whose reports the build read: their relay count is the snapshot's */
  const inBuild = new Set(defaults)
  const store = browser ? prefs() : null
  const readSelected = (): string[] => {
    const v = store?.get('monitors.selected')
    return Array.isArray(v) ? v.filter((p): p is string => typeof p === 'string' && HEX.test(p)) : []
  }

  let selected: string[] = $state(readSelected())
  let minActive = $state((store?.get('monitors.minActive') as number | undefined) ?? 3)
  // svelte-ignore state_referenced_locally
  let multiplier = $state(
    store ? clampMultiplier(store.get('nip66.freshness')) : (givenMultiplier ?? MULTIPLIER.default),
  )
  const custom = $derived(selected.length > 0)

  /** what the browser learned: a newer report, a live relay count */
  type Live = {
    lastReport?: number
    count?: number | null
    partial?: boolean
    counting?: boolean
    /** a live count got no answer */
    failed?: boolean
    /** the count is of an inactive monitor's last reports, not current */
    stale?: boolean
    /** its newest report (unix s), when stale */
    staleAt?: number | null
  }
  let live: Map<string, Live> = $state.raw(new Map())
  const setLive = (pk: string, patch: Live) => {
    const next = new Map(live)
    next.set(pk, { ...live.get(pk), ...patch })
    live = next
  }
  /** the time activity is judged at (unix s): the snapshot's until live reports arrive, then now */
  // svelte-ignore state_referenced_locally
  let judgeAt = $state(at)
  const lastOf = (r: MonitorRow) => Math.max(r.lastReport ?? 0, live.get(r.pubkey)?.lastReport ?? 0) || null
  // per monitor: one the relays told us nothing about keeps the snapshot's judgement (judged at the snapshot's time);
  // judging its snapshot report at now would turn an old build's monitors overdue as soon as any other one answered
  const stateOf = (r: MonitorRow): MonitorState =>
    monitorState(
      { lastReport: lastOf(r), frequency: r.frequency },
      judgeTime(live.get(r.pubkey)?.lastReport, at, judgeAt),
      multiplier,
    )

  /** automatic selection (sources/monitors.ts › liveAuthors): the defaults, topped up with the best other active
   *  monitors while fewer than `monitors.minActive` defaults were active at the snapshot */
  const auto = $derived(
    new Set(
      liveAuthors([], defaults, parseFill(monitorFill(given, defaults, at, 20, multiplier)), minActive),
    ),
  )
  const isUsed = (pk: string) => (custom ? selected.includes(pk) : auto.has(pk))
  const countOf = (r: MonitorRow) => relayCount(r, inBuild.has(r.pubkey), live.get(r.pubkey)?.count)

  // the one-time order: in use first, then activity, then the most relays (never re-sorted on live data)
  // svelte-ignore state_referenced_locally
  const rows = initialOrder(
    given,
    (r) => isUsed(r.pubkey),
    (r) => stateOf(r).key,
    countOf,
  )
  // svelte-ignore state_referenced_locally
  const spec = monitorsSpec(() => at)
  const { fields, columns } = spec
  const colKeys = columns.map((c) => c.key)
  const engine = createEngine(rows, fields, spec.text)
  const presets = createPresets(typeof localStorage === 'undefined' ? null : localStorage, fields, colKeys, {
    ns: 'monitors',
    filters: spec.filters,
    columns: spec.columnSets,
  })
  const fieldKeys = Object.keys(fields)
  const located = rows.filter((r) => r.located)

  /** monitors announced after the snapshot (live); appended to the engine's rows */
  let extra: MonitorRow[] = $state.raw([])
  const all = $derived([...rows, ...extra])
  const isActive = (r: MonitorRow) => stateOf(r).key === 'on'

  // "hide inactive" (on by default; the visitor's last choice is kept on this device)
  const HIDE_KEY = 'nw.monitors.hideInactive'
  let hide = $state(browser ? localStorage.getItem(HIDE_KEY) !== 'off' : true)
  /** the rows "hide inactive" keeps; fixed until the visitor sorts or flips the toggle */
  // svelte-ignore state_referenced_locally
  let kept: Set<string> = $state.raw(keptRows(rows, hide, isActive, (r) => isUsed(r.pubkey)))
  /** rows added after the last re-order, shown below the others in arrival order */
  let appended: string[] = $state.raw([])
  /** the pointer or keyboard focus is in the table: new rows wait */
  let interacting = false
  const queue = insertionQueue(() => interacting)
  let waiting = $state(0)
  /** a monitor that should now be shown (announced live, or found active while hidden): queue it, append when free */
  function offer(pk: string) {
    if (kept.has(pk) || appended.includes(pk)) return
    queue.add(pk)
    flush()
  }
  function flush() {
    const pks = queue.flush()
    waiting = queue.size()
    if (!pks.length) return
    appended = [...appended, ...pks]
    kept = new Set([...kept, ...pks])
  }
  /** a re-order point (the visitor's own action): everything shown joins the normal order */
  function rekeep() {
    kept = keptRows(all, hide, isActive, (r) => isUsed(r.pubkey))
    appended = []
    queue.flush()
    waiting = 0
  }

  let st: TableState = $state(decodeState(new URLSearchParams(), fields, colKeys))
  let pop = $state(false)
  let popAt = $state({ top: 0, left: 0 })
  let presetName = $state('')
  let presetList = $state(presets.filters())
  // svelte-ignore state_referenced_locally
  let now = $state(at * 1000)
  const ran = $derived.by(() => {
    void all // the engine's rows change when monitors are announced live
    return engine.run({ filter: st.filter, search: st.q, sort: st.sort })
  })
  /** what the table shows: the kept rows in the engine's order, then the appended ones in arrival order */
  const shown = $derived.by(() => {
    const app = new Set(appended)
    const byKey = new Map(ran.map((r) => [r.pubkey, r]))
    return [
      ...ran.filter((r) => kept.has(r.pubkey) && !app.has(r.pubkey)),
      ...appended.flatMap((pk) => byKey.get(pk) ?? []),
    ]
  })
  const nRules = $derived(st.filter.items.length)
  const states = $derived(all.map((r) => stateOf(r).key))
  const count = (k: string) => states.filter((s) => s === k).length
  const inUse = $derived(custom ? selected.length : auto.size)
  const hidden = $derived(ran.length - shown.length)

  const info = (r: MonitorRow): RowInfo => {
    const s = stateOf(r)
    const used = isUsed(r.pubkey)
    const l = live.get(r.pubkey)
    return {
      state: s,
      used,
      kind: used ? 'used' : s.key === 'on' ? 'idle' : 'inactive',
      count: countOf(r),
      partial: !!l?.partial,
      counting: !!l?.counting,
      failed: !!l?.failed,
      stale: l?.count != null && !!l.stale,
      staleAt: l?.staleAt ?? null,
      fresh: appended.includes(r.pubkey) && extra.some((x) => x.pubkey === r.pubkey),
      lastReport: lastOf(r),
    }
  }

  function push(next: Partial<TableState>) {
    st = { ...st, ...next }
    const q = encodeState(st).toString()
    history.replaceState(history.state, '', `${location.pathname}${q ? `?${q}` : ''}`)
  }
  const sortBy = (key: string) => {
    push({
      sort: st.sort?.key === key ? { key, dir: st.sort.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' },
    })
    rekeep()
  }
  const applyPreset = (pid: string) => {
    const p = presets.filters().find((x) => x.id === pid)
    if (p) push({ filter: structuredClone($state.snapshot(p.filter) as Group), preset: p.id })
  }
  const setFilter = (filter: Group) => push({ filter, preset: null })
  const firstOp = (f: string) => OPS[fields[f]!.type][0]!
  const blank = (f: string): Rule['v'] => (fields[f]!.type === 'bool' ? true : '')
  const addRule = () =>
    setFilter({
      mode: st.filter.mode,
      items: [...st.filter.items, { f: 'monitor', op: firstOp('monitor'), v: '' }],
    })
  const updateRule = (i: number, patch: Partial<Rule>) =>
    setFilter({
      ...st.filter,
      items: st.filter.items.map((it, j) => (j === i && !isGroup(it) ? { ...it, ...patch } : it)),
    })
  const removeRule = (i: number) =>
    setFilter({ ...st.filter, items: st.filter.items.filter((_, j) => j !== i) })
  function valueOf(f: string, raw: string): Rule['v'] {
    const t = fields[f]!.type
    if (t === 'num') return Number(raw)
    if (t === 'bool') return raw === 'true'
    return raw.slice(0, 64)
  }
  function savePreset() {
    const p = presets.saveFilter(presetName, $state.snapshot(st.filter) as Group)
    presetList = presets.filters()
    presetName = ''
    push({ preset: p.id })
  }
  /** Open the filter builder under its button (js/table.js › placeUnder). */
  function openPop(e: MouseEvent) {
    if (pop) return void (pop = false)
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    popAt = {
      top: Math.round(r.bottom + 6),
      left: Math.round(Math.max(8, Math.min(r.left, innerWidth - 648))),
    }
    pop = true
  }
  const setView = (view: 'table' | 'map') => push({ view })
  function setHide(on: boolean) {
    hide = on
    try {
      localStorage.setItem(HIDE_KEY, on ? 'on' : 'off')
    } catch {
      /* private mode: this visit only */
    }
    rekeep()
  }

  // ---- live (monitors-live.ts, loaded on mount when NIP-66 is enabled) ----
  type LiveMod = typeof import('./monitors-live.ts')
  let liveMod: Promise<{ mod: LiveMod; pool: import('./monitors-live.ts').LivePool }> | null = null
  let relays: string[] = []
  const loadLive = () =>
    (liveMod ??= Promise.all([import('./monitors-live.ts'), import('../../runtime/store.ts')]).then(
      ([mod, rt]) => ({
        mod,
        pool: rt.getRuntime().pool as unknown as import('./monitors-live.ts').LivePool,
      }),
    ))

  /**
   * Count the relays one monitor reports now (the `?` button, and a monitor just ticked). A monitor that is not on
   * schedule has nothing in its window, and 0 would read as "reports no relays": its last reports are counted
   * instead, whatever their age, and shown as not current.
   */
  async function countNow(pk: string) {
    const r = all.find((x) => x.pubkey === pk)
    if (!r || !relays.length || live.get(pk)?.counting) return
    setLive(pk, { counting: true })
    try {
      const { mod, pool } = await loadLive()
      if (stateOf(r).key !== 'on') {
        const old = await mod.countLatest(pool, relays, pk)
        setLive(
          pk,
          old
            ? { counting: false, count: old.n, partial: !old.complete, stale: true, staleAt: old.newest }
            : { counting: false, failed: true },
        )
        return
      }
      const res = await mod.countRelays(
        pool,
        relays,
        pk,
        r.frequency,
        multiplier,
        Math.floor(Date.now() / 1000),
      )
      setLive(
        pk,
        res
          ? { counting: false, count: res.n, partial: !res.complete, stale: false }
          : { counting: false, failed: true },
      )
    } catch {
      setLive(pk, { counting: false, failed: true })
    }
  }

  /** The monitors NIP-66 queries use (preference `monitors.selected`); empty means the defaults. */
  function choose(pubkey: string, on: boolean) {
    const base = custom ? selected : [...auto]
    const next = on ? [...new Set([...base, pubkey])] : base.filter((p) => p !== pubkey)
    // an empty custom set would read as "auto": keep the choice explicit by never saving it empty
    selected = next.length ? next : selected
    store?.set('monitors.selected', $state.snapshot(selected))
    const r = all.find((x) => x.pubkey === pubkey)
    if (on && r && countOf(r) === null) void countNow(pubkey)
  }
  function backToAuto() {
    selected = []
    store?.set('monitors.selected', [])
  }

  $effect(() => {
    const n = shown.length
    document.querySelectorAll('[data-shown-n]').forEach((el) => (el.textContent = fmtN(n)))
  })

  onMount(() => {
    st = decodeState(new URLSearchParams(location.search), fields, colKeys)
    if (st.view !== 'map') st.view = 'table'
    now = Date.now()
    const off = store!.subscribe((_, changed) => {
      if (changed.includes('monitors.selected')) selected = readSelected()
      if (changed.includes('monitors.minActive')) minActive = store!.get('monitors.minActive') as number
      if (changed.includes('nip66.freshness')) multiplier = clampMultiplier(store!.get('nip66.freshness'))
    })
    document
      .querySelectorAll<HTMLElement>('[data-static-table="monitors"]')
      .forEach((el) => (el.hidden = true))
    const close = (e: KeyboardEvent) => e.key === 'Escape' && (pop = false)
    addEventListener('keydown', close)

    // live: each monitor's newest report (activity judged again, now), then announcements of new monitors
    let stopped = false
    let unwatch = () => {}
    // test builds only (relay/test-overrides.ts's rule, inlined so a production build folds it away entirely):
    // ?nw-test-relay=ws://127.0.0.1:PORT replaces the live relays
    const testRelay =
      import.meta.env.DEV || import.meta.env.PUBLIC_NW_TEST_OVERRIDES === '1'
        ? (new URLSearchParams(location.search).get('nw-test-relay') ?? '')
        : ''
    relays = /^ws:\/\/127\.0\.0\.1:\d{2,5}\/?$/.test(testRelay) ? [testRelay] : list(host?.dataset.live)
    const enabled = store!.get('sources.enabled') as string[]
    if (relays.length && enabled.includes('nip66') && store!.get('table.live') !== false)
      void loadLive()
        .then(async ({ mod, pool }) => {
          const known = (pk: string) => all.some((r) => r.pubkey === pk)
          const learn = async (pks: string[]) => {
            const newest = await mod.newestReports(pool, relays, pks)
            // nothing came back (relays down, sockets blocked): keep judging as of the snapshot, or every
            // monitor would turn overdue against reports the snapshot already had
            if (stopped || !newest.size) return
            const next = new Map(live)
            for (const [pk, t] of newest) next.set(pk, { ...next.get(pk), lastReport: t })
            live = next
            judgeAt = Math.floor(Date.now() / 1000)
            now = Date.now()
            // a monitor "hide inactive" left out that turns out to be active now is offered like a new one
            if (hide) for (const r of all) if (pks.includes(r.pubkey) && isActive(r)) offer(r.pubkey)
          }
          await learn(rows.map((r) => r.pubkey))
          if (stopped) return
          unwatch = mod.watchAnnouncements(pool, relays, at, known, (m) => {
            if (known(m.pubkey)) return
            extra = [
              ...extra,
              {
                pubkey: m.pubkey,
                name: shortKey(m.npub),
                path: '',
                nostrwatch: false,
                frequency: m.frequency,
                checks: m.checks,
                networks: m.networks,
                relaysSeen: 0,
                relaysReported: null,
                lastReport: null,
                located: false,
              },
            ]
            engine.setRows([...rows, ...extra])
            void learn([m.pubkey]).then(() => {
              const r = extra.find((x) => x.pubkey === m.pubkey)
              if (r && (!hide || isActive(r))) offer(m.pubkey)
            })
          })
          if (host) host.dataset.monitorsLive = 'on'
        })
        .catch(() => {})

    return () => {
      stopped = true
      unwatch()
      off()
      removeEventListener('keydown', close)
    }
  })
</script>

<div class="app-head" data-static-table={ssr ? 'monitors' : undefined}>
  <div class="app-row">
    <h1 class="px-h1 app-title" data-reveal="0">monitors</h1>
    <div class="statline">
      <span class="stat" data-reveal="1"
        ><b class="num ok-text">{fmtN(count('on'))}</b> <span class="muted">on schedule</span></span
      >
      <span class="stat" data-reveal="1"
        ><b class="num warn-text">{fmtN(count('behind'))}</b> <span class="muted">behind</span></span
      >
      <span class="stat" data-reveal="1"
        ><b class="num bad-text">{fmtN(count('overdue') + count('silent'))}</b>
        <span class="muted">inactive</span></span
      >
      <span class="stat" data-reveal="1"
        ><b class="num" data-in-use>{fmtN(inUse)}</b> <span class="muted">in use</span></span
      >
    </div>
    <span class="spacer"></span>
    <div class="seg-ctl" role="group" aria-label="view">
      <button aria-pressed={st.view !== 'map'} onclick={() => setView('table')}>table</button>
      <button aria-pressed={st.view === 'map'} onclick={() => setView('map')}>map</button>
    </div>
  </div>
  <div class="app-row">
    {#if custom}
      <span
        class="muted ellipsis mode-note"
        title="your choice is saved in your preferences on this device. go back to the defaults at any time."
        >your choice · {selected.length} monitors<button class="btn ghost xs" onclick={backToAuto}
          >use the defaults</button
        ></span
      >
    {:else}
      <span
        class="muted ellipsis mode-note"
        title="by default the site reads the nostr.watch monitors and Fisherman. if too few of them are reporting, it adds the best other active monitors. tick any monitor to choose your own set."
        >using the default monitors · tick any to choose your own</span
      >
    {/if}
    {#if waiting}
      <span class="muted mon-waiting" role="status"
        >{waiting} new {waiting === 1 ? 'monitor' : 'monitors'} found · added below when you leave the table</span
      >
    {/if}
    <span class="spacer"></span>
    {#if st.view !== 'map'}
      <label class="mon-hide" title="inactive: no report within its own schedule (frequency × the multiplier)"
        ><input type="checkbox" checked={hide} onchange={(e) => setHide(e.currentTarget.checked)} />hide
        inactive{#if hide && hidden > 0}<span class="muted"> ({fmtN(hidden)})</span>{/if}</label
      >
      <button
        class={['btn ghost xs mon-filter', nRules && 'on']}
        aria-expanded={pop}
        aria-haspopup="dialog"
        onclick={openPop}>filter{nRules ? ` · ${nRules}` : ''}</button
      >
    {/if}
  </div>
</div>

{#if pop && st.view !== 'map'}
  <div
    class="popover drop fb-pop"
    role="dialog"
    aria-label="filter builder"
    style:top={`${popAt.top}px`}
    style:left={`${popAt.left}px`}
  >
    <div class="pop-head">
      <h3 class="px-label">filter</h3>
      <span class="spacer"></span><span class="muted">{fmtN(shown.length)} match</span>
    </div>
    <div class="chips mon-presets" role="group" aria-label="presets">
      {#each presetList.filter((p) => p.pinned) as p (p.id)}
        <button class="chip" aria-pressed={st.preset === p.id} onclick={() => applyPreset(p.id)}
          >{p.name}</button
        >
      {/each}
    </div>
    <div class="fb-group">
      <div class="fb-mode">
        <span class="muted">match</span>
        <div class="seg-ctl xs" role="group" aria-label="match">
          <button
            aria-pressed={st.filter.mode === 'and'}
            onclick={() => setFilter({ ...st.filter, mode: 'and' })}>all</button
          >
          <button
            aria-pressed={st.filter.mode === 'or'}
            onclick={() => setFilter({ ...st.filter, mode: 'or' })}>any</button
          >
        </div>
        <span class="muted">of these</span>
      </div>
      {#each st.filter.items as it, i (i)}
        {#if isGroup(it)}
          <div class="fb-group nested">
            <div class="fb-mode">
              <span class="muted">group: {it.items.length} rules</span>
              <button class="iconbtn xs" aria-label="remove group" onclick={() => removeRule(i)}
                ><UiIcon name="x" /></button
              >
            </div>
          </div>
        {:else}
          <div class="fb-rule">
            <select
              class="in xs"
              aria-label="field"
              value={it.f}
              onchange={(e) => {
                const f = e.currentTarget.value
                updateRule(i, { f, op: firstOp(f), v: blank(f) })
              }}
            >
              {#each fieldKeys as k (k)}<option value={k}>{fields[k]!.label}</option>{/each}
            </select>
            <select
              class="in xs"
              aria-label="operator"
              value={it.op}
              onchange={(e) => updateRule(i, { op: e.currentTarget.value })}
            >
              {#each OPS[fields[it.f]!.type] as op (op)}<option value={op}>{op}</option>{/each}
            </select>
            {#if fields[it.f]!.type === 'bool'}
              <div class="seg-ctl xs" role="group" aria-label="value">
                <button aria-pressed={it.v === true} onclick={() => updateRule(i, { v: true })}>yes</button>
                <button aria-pressed={it.v === false} onclick={() => updateRule(i, { v: false })}>no</button>
              </div>
            {:else}
              <input
                class="in xs"
                aria-label="value"
                maxlength="64"
                placeholder={fields[it.f]!.type === 'date'
                  ? '6h, 2d'
                  : fields[it.f]!.type === 'num'
                    ? 'number'
                    : 'text'}
                value={String(it.v ?? '')}
                oninput={(e) => updateRule(i, { v: valueOf(it.f, e.currentTarget.value) })}
              />
            {/if}
            <button class="iconbtn xs" aria-label="remove rule" onclick={() => removeRule(i)}
              ><UiIcon name="x" /></button
            >
          </div>
        {/if}
      {/each}
      <div class="fb-add">
        <button class="btn ghost xs" onclick={addRule}><UiIcon name="plus" />rule</button>
      </div>
    </div>
    <div class="pop-foot">
      <input
        class="in xs"
        placeholder="preset name"
        aria-label="preset name"
        maxlength="40"
        bind:value={presetName}
      />
      <button class="btn primary xs" onclick={savePreset} disabled={!presetName.trim()}>save as preset</button
      >
      <span class="spacer"></span>
      <button class="btn ghost xs" onclick={() => setFilter({ ...st.filter, items: [] })}>clear</button>
      <button class="btn xs" onclick={() => (pop = false)}>done</button>
    </div>
  </div>
{/if}

<div class="viewhost" data-view={st.view === 'map' ? 'map' : 'table'}>
  {#if st.view === 'map'}
    <div class="scrollpane pad">
      <div class="map">
        <NappletSlot
          id="monitors-map"
          initial="flat"
          label="monitor locations"
          chrome={false}
          look="monitors"
          monitors={located.map((r) => r.pubkey)}
        />
      </div>
      <p class="muted note">{located.length} of {rows.length} monitors publish a geohash</p>
    </div>
  {:else}
    <MonitorsTable
      rows={shown}
      {info}
      sort={st.sort}
      {now}
      {fmtN}
      {ssr}
      onSort={sortBy}
      onUse={choose}
      onCount={(pk) => void countNow(pk)}
      onInteract={(on) => {
        interacting = on
        flush()
      }}
      onClear={() => applyPreset('all')}
    />
  {/if}
</div>
