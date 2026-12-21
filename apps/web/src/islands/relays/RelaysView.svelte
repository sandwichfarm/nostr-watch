<script lang="ts">
  // Relays island (M6.4–M6.7; mockups relays.html, js/pages/relays.js, js/table.js): the app-like fixed viewport's
  // two rows of chrome, then a virtualised `table.dt`, cards, charts, or the monitor-globe napplet for the map (its own selector: flat or globe), over the
  // snapshot and kept live by NIP-66. State lives in the URL; presets persist locally; rows flash like the old site.
  // The island's nodes sit directly in `main.app-main`, so the shell's `.app-head` / `.viewhost` rules apply.
  import { onMount, tick } from 'svelte'
  import { SvelteMap } from 'svelte/reactivity'
  import {
    Virtualizer,
    elementScroll,
    observeElementOffset,
    observeElementRect,
  } from '@tanstack/virtual-core'
  import type { RelayRow as SnapshotRelay } from '../../table/row.ts'
  import {
    relayFields,
    COLUMNS,
    COLUMN_GROUPS,
    DEFAULT_COLUMNS,
    DEFAULT_SORT,
    GROUPS,
    MOBILE_COLUMNS,
    columnByKey,
    type Column,
  } from '../../table/fields.ts'
  import { createEngine } from '../../table/engine.ts'
  import { createPresetCounter, relaySearch } from '../../table/preset-counts.ts'
  import PresetChips from './PresetChips.svelte'
  import { OPS, OP_LABEL, countRules, isGroup, ruleText, type Group, type Rule } from '../../table/query.ts'
  import {
    decodeState,
    encodeState,
    openingParams,
    rememberState,
    type TableState,
    type View,
  } from '../../table/url-state.ts'
  import {
    createPresets,
    DEFAULT_CARD_FIELDS,
    type ColumnPreset,
    type FilterPreset,
    type PresetView,
  } from '../../table/presets.ts'
  import { copyText } from '../../ui/copy.ts'
  import { cssRelayMedia } from '../../security/urls.ts'
  import {
    SHARE_COLORS,
    countBy,
    fastest,
    fmtN as fmtNum,
    hbars,
    histogram,
    median,
    pct,
    softwareShare,
  } from '../../table/relay-views.ts'
  import { stamp } from '../../domain/format.ts'
  import { numMode, timeMode } from '../../prefs/modes.svelte.ts'
  import { relayTint, relayTintColor } from '../../domain/pastel.ts'
  import AddButton from '../personal/AddButton.svelte'
  import { personal } from '../../personal/session.ts'
  import { FAVORITES, SET, listAddress, listKey } from '../../personal/lists.ts'
  import SelectionBar from './SelectionBar.svelte'
  import { localMonitor, localResult } from '../../local/monitor.ts'
  import { withLocal } from '../../local/rows.ts'
  import { relayPath } from '../../domain/relay-path.ts'
  import { createOrderHold } from './order-hold.ts'
  import { createFlasher } from '../../motion/flash.ts'
  import { appAnnouncer, region, type LiveChange } from '../shell/announce.ts'
  import { prefs } from '../../prefs/store.ts'
  import { cssRect, cssViewport } from '../../prefs/scale.ts'
  import { getRuntime } from '../../runtime/store.ts'
  import { relayKey, type RelayPatch } from '../../sources/contract.ts'
  import RelayMark from '../../ui/RelayMark.svelte'
  import UiIcon from '../../ui/UiIcon.svelte'
  import UptimeStrip from '../../ui/UptimeStrip.svelte'
  import UptimeCell from '../../ui/UptimeCell.svelte'
  import RichSelect, { type RichOption } from '../../ui/RichSelect.svelte'
  import NappletSlot from '../../napplets/NappletSlot.svelte'
  import { placeOf } from '../../napplets/policy.ts'
  import { byKey, changedFields, mergePatch, queuedPatch, startLive } from './live.ts'
  import { takeSelection } from '../compare/model.ts'
  import { liveAuthors } from '../../sources/monitors.ts'
  import { rejudge } from '../../table/row.ts'
  import { nip66Since, runStateChain, stateNote } from '../../sources/state-chain.ts'
  import { patchesFrom30166 } from '../../sources/nip66.ts'
  import { healthLog } from '../../sources/health-log.ts'
  import { verifyEvent } from 'applesauce-core/helpers/event'

  let {
    relays,
    liveRelays = [],
    defaultMonitors = [],
    freqs = new Map(),
    snapshotAt = 0,
    restBase = undefined,
    cvm = undefined,
    pool = 8,
    total: networkTotal,
  }: {
    relays: SnapshotRelay[]
    liveRelays?: string[]
    /** The build's monitors: the live layer's authors until the visitor chooses their own. */
    defaultMonitors?: string[]
    /** announced monitors' frequencies by key prefix (sources/monitors.ts › parseFreqs), for NIP-66 freshness */
    freqs?: ReadonlyMap<string, number>
    /** when the snapshot was taken (s): the clock rows only the snapshot has seen are judged at */
    snapshotAt?: number
    /** the API base this build allows, for the current-state chain (sources/state-chain.ts) */
    restBase?: string
    /** the CVM server this build allows, connected only when the chain reaches it */
    cvm?: { pubkey: string; relays: string[] }
    pool?: number
    total?: number
  } = $props()

  const VIEWS: View[] = ['table', 'cards', 'map', 'charts']
  const nowS = () => Math.floor(Date.now() / 1000)
  /** the visitor's NIP-66 freshness multiplier (its default is the build's: prefs/registry.ts › buildFreshness) */
  const multiplier = () => prefs().get('nip66.freshness') as number

  const fields = relayFields()
  const colKeys = COLUMNS.map((c) => c.key)
  // svelte-ignore state_referenced_locally
  const engine = createEngine(relays, fields, relaySearch)
  // Keep the remote rows pristine when overlaying local observations. Repeated sweeps never add extra monitors.
  let providerRows = engine.rows()
  const providers = byKey(providerRows)
  type Changes = Map<string, readonly string[]>
  let offscreen: Changes = new Map()
  let flashVisible: (changes: Changes) => boolean = () => false
  const checkers = $derived(
    pool +
      Number($localMonitor.mode !== 'fallback' || $localMonitor.fallback || $localMonitor.results.size > 0),
  )
  function paintRows(state = $localMonitor, how: 'live' | 'quiet' | 'caughtUp' = 'quiet') {
    const rows = withLocal(providerRows, state)
    const before = engine.rows()
    if (rows === before) return
    const changes: Changes = new Map()
    if (how === 'live') {
      // Unchanged remote rows and local overlays retain their object identity.
      // A pending-count update alone must neither flash nor delay the next sort.
      let byUrl: Map<string, SnapshotRelay> | undefined
      for (const [i, row] of rows.entries()) {
        if (row === before[i]) continue
        const prev =
          before[i]?.url === row.url
            ? before[i]
            : (byUrl ??= new Map(before.map((r) => [r.url, r]))).get(row.url)
        const keys = prev ? changedFields(prev, row) : ['state', 'rtt', 'lastSeen', 'seenBy']
        const changed = keys.flatMap((k) =>
          k === 'rtt' && prev
            ? (['open', 'read', 'write'] as const).filter((col) => prev.rtt[col] !== row.rtt[col])
            : (CELL_OF[k] ?? []),
        )
        if (changed.length) changes.set(row.url, changed)
      }
      if (changes.size) frozen ??= shown.map((r) => r.url)
      else if (before.length === rows.length) return
    }
    engine.setRows(rows)
    version++
    if (changes.size) {
      for (const [url, keys] of changes) offscreen.set(url, keys)
      orderHold.touch(flashVisible(changes))
    }
  }
  const store = typeof localStorage === 'undefined' ? null : localStorage
  const presets = createPresets(store, fields, colKeys, { ns: 'relays' })
  // svelte-ignore state_referenced_locally
  const totalRelays = networkTotal ?? relays.length
  // svelte-ignore state_referenced_locally
  const medianOpen = median(relays.map((r) => r.rtt.open).filter((v): v is number => v != null))

  /** URL state, with the mockup's defaults: the `online` preset, newest report first. */
  function initialState(params: URLSearchParams): TableState {
    const s = decodeState(params, fields, colKeys)
    if (!params.has('f')) {
      const p = presets.filters().find((x) => x.id === (s.preset ?? 'online'))
      if (p) {
        s.filter = structuredClone(p.filter)
        s.preset = p.id
      }
    }
    s.sort ??= { ...DEFAULT_SORT }
    return s
  }

  // push() replaces the state as a whole. Keep nested filter rules plain so
  // evaluating them for every row doesn't register thousands of reactive reads.
  let st: TableState = $state.raw(initialState(new URLSearchParams()))
  let version = $state(0) // bumps when live data changes the rows
  let frozen = $state.raw<string[] | null>(null) // the display order while live reports wait to re-order it (order-hold.ts)
  let pointerIn: Element | null = null // the rows' container while the pointer is over the rows
  let pop: 'filter' | 'cols' | 'presets' | null = $state(null)
  let popAt = $state({ top: 0, left: 0 })
  let presetName = $state('')
  let colSetName = $state('')
  let presetList = $state.raw(presets.filters())
  const pinned = $derived(presetList.filter((p) => p.pinned))
  const countPresets = $derived(createPresetCounter(pinned, fields))
  const search = $derived(st.q)
  const counts = $derived.by(() => {
    void version
    return countPresets(engine.rows(), search)
  })
  /** the cards view has its own field set (table/presets.ts › SetView): the picker drives whichever is shown */
  const cards = $derived(st.view === 'cards')
  const pickerName = $derived(cards ? 'fields' : 'columns')
  /** identity slots every card has: not in the cards' field picker */
  const CARD_FIXED = ['host', 'state']
  const picked = $derived(
    cards
      ? (st.fields ?? DEFAULT_CARD_FIELDS).filter((k) => !CARD_FIXED.includes(k))
      : (st.cols ?? DEFAULT_COLUMNS),
  )
  const pickedCols = $derived(picked.map((k) => columnByKey(k)!).filter(Boolean))
  /** the card's field area: the picked fields minus the description (it has its own slot) */
  const cardList = $derived(pickedCols.filter((c) => c.key !== 'description'))
  /** a field's card value: the registry's format, with units and the table's relative times */
  function cardValue(c: Column, r: SnapshotRelay): string | null {
    if (c.key === 'last') return ago(r.lastSeen)
    if (c.key === 'seen') return `${r.seenBy}/${checkers}`
    const v = c.fmt?.(r) ?? null
    return v == null ? null : c.unit ? `${v} ${c.unit}` : v
  }
  let setsVersion = $state(0)
  /** the visitor's own column and card field sets, for the presets manager */
  const mySets = $derived.by(() => {
    void setsVersion
    return [...presets.columnSets('table'), ...presets.columnSets('cards')]
      .filter((c) => !c.builtin)
      .map((c) => ({ ...c }))
  })
  const colSets = $derived.by(() => {
    void setsVersion
    // copies: a rename changes a stored preset in place, and the list must see the new name
    return presets.columnSets(cards ? 'cards' : 'table').map((p) => ({ ...p }))
  })
  let scrollEl: HTMLDivElement | undefined = $state()
  let cardsEl: HTMLDivElement | undefined = $state()
  let items: { index: number; start: number; end: number; key: string | number | bigint }[] = $state.raw([])
  let total = $state(0)
  let mobile = $state(false) // < 840 px: four columns (js/table.js › MOBILE_COLS)
  let stacked = $state(false) // < 560 px: two-line rows, no header
  // svelte-ignore state_referenced_locally
  let selected: string[] = $state.raw(takeSelection(withLocal(relays, $localMonitor))) // Back from /compare/ finds the selection again
  const selectedSet = $derived(new Set(selected))
  const favorites = $derived(
    new Set(
      $personal.network?.lists.find((l) => l.key === listKey(SET, FAVORITES))?.entries.map((e) => e.url),
    ),
  )
  let paused = $state(false)
  const queue = new SvelteMap<string, RelayPatch>()
  let copied = $state(false)
  let scheme: 'dark' | 'light' = $state('dark')
  /** preferences › relay colours: the chart series take the relay's own colour, or one neutral colour */
  let relayColors = $state(true)
  /** `quiet` (a re-judgement) and `caughtUp` (the reports since the build, on load): no flash, no announcement */
  let applyPatches: (p: RelayPatch[], how?: 'quiet' | 'caughtUp') => void = () => {}
  /** rows the live layer has refreshed since mount: judged at the wall clock, the rest at the snapshot's time */
  const liveKeys = new Set<string>()
  let sourceNote = $state('')
  let stateSource = $state('')
  let snapshotNote = $state('')
  const showSnapshot = $derived(stateSource === 'local' && (!$localMonitor.fallback || $localMonitor.error))

  const cols = $derived(
    (mobile ? MOBILE_COLUMNS : (st.cols ?? DEFAULT_COLUMNS)).map((k) => columnByKey(k)!).filter(Boolean),
  )
  const shown = $derived.by(() => {
    void version
    // Avoid sorting the entire directory on every batch while its order is held.
    if (!frozen) return engine.run({ filter: st.filter, search: st.q, sort: st.sort })
    const m = new Map(engine.rows().map((r) => [r.url, r]))
    return frozen.map((k) => m.get(k)).filter((r): r is SnapshotRelay => !!r)
  })
  // the map follows the table: unfiltered, every placed relay (the relays layer); filtered, just the rows shown
  // (monitor-globe's reach layer with these places, NAP-CONFIG). The default preset is no filter of the visitor's:
  // a live report that takes a relay offline must not swap the layer, and the napplet's selector, under them.
  const mapPlaces = $derived.by(() => {
    void version
    if (!st.q.trim() && st.preset === 'online' && presetClean) return ''
    if (shown.length >= engine.rows().length) return ''
    return shown
      .map((r) => placeOf(r.geo, r.url, r.state))
      .filter(Boolean)
      .join(' ')
  })
  const presetClean = $derived.by(() => {
    const p = presetList.find((x) => x.id === st.preset)
    return !!p && JSON.stringify(p.filter) === JSON.stringify(st.filter)
  })
  const padStart = $derived(stacked ? 0 : 30) // sticky header, including its border
  const padTop = $derived(items.length ? Math.max(0, items[0]!.start - padStart) : 0)
  const padBottom = $derived(items.length ? Math.max(0, total - items.at(-1)!.end) : 0)
  const colspan = $derived(stacked ? 2 : cols.length + 1)

  const orderHold = createOrderHold({
    busy: () =>
      !!pointerIn?.isConnected ||
      !!scrollEl?.querySelector('[data-key]:focus-visible, [data-key] :focus-visible') ||
      !!cardsEl?.querySelector(':focus-visible'),
    release: () => {
      frozen = null
      // Reports below the viewport (including virtualized rows) may now have
      // moved into view. Give them one chance to flash, then forget them.
      const incoming = offscreen
      offscreen = new Map()
      if (incoming.size) void tick().then(() => flashVisible(incoming))
      if (deferred.length) applyPatches([])
    },
  })
  /** live reports that came in while a due re-order waits for the last flash */
  let deferred: RelayPatch[] = []
  function thaw() {
    frozen = null
    offscreen.clear()
    orderHold.reset()
    if (deferred.length) queueMicrotask(() => applyPatches([])) // after the change that thawed the order
  }
  const enterRows = (e: PointerEvent) => void (pointerIn = e.currentTarget as Element)
  /** looked at once the focus has landed: it may only be moving to the next row */
  const leaveFocus = () => void setTimeout(orderHold.look)
  const leaveRows = () => {
    pointerIn = null
    orderHold.look()
  }

  function push(next: Partial<TableState>) {
    if ('sort' in next || 'filter' in next || 'q' in next || 'view' in next) thaw() // the visitor's own change shows at once
    st = { ...st, ...next }
    const isDefault = st.sort?.key === DEFAULT_SORT.key && st.sort.dir === DEFAULT_SORT.dir
    const params = encodeState(isDefault ? { ...st, sort: null } : st)
    const q = params.toString()
    history.replaceState(history.state, '', `${location.pathname}${q ? `?${q}` : ''}`)
    rememberState(store, 'relays', params) // the next visit opens the table as it was left
  }
  const sortBy = (key: string) =>
    push({
      sort:
        st.sort?.key === key
          ? { key, dir: st.sort.dir === 'asc' ? 'desc' : 'asc' }
          : { key, dir: key === DEFAULT_SORT.key ? DEFAULT_SORT.dir : 'asc' },
    })
  const setView = (view: View) => push({ view })
  /** A preset sets the filter, and the layout, columns, card fields and banners when it carries a view. */
  const applyPreset = (id: string) => {
    const p = presets.filters().find((x) => x.id === id)
    if (!p) return
    push({
      filter: structuredClone($state.snapshot(p.filter)) as Group,
      preset: p.id,
      ...viewPatch(p.view),
    })
  }
  function viewPatch(v: PresetView | undefined): Partial<TableState> {
    if (!v) return {}
    return {
      ...(v.layout ? { view: v.layout } : {}),
      ...(v.cols ? { cols: [...v.cols] } : {}),
      ...(v.fields ? { fields: [...v.fields] } : {}),
      ...('banners' in v || v.layout ? { banners: !!v.banners } : {}),
    }
  }
  /** the view as it is now, for "save this view" and "attach the current view" */
  const currentView = (): PresetView => ({
    layout: cards ? 'cards' : 'table',
    ...(cards ? { fields: [...picked] } : { cols: [...picked] }),
    ...(st.banners ? { banners: true } : {}),
  })
  /** a preset's view in words: "cards · 4 fields · banners" */
  function viewText(v: PresetView | undefined): string {
    if (!v) return 'filters only'
    const set = (keys: string[] | undefined, view: 'table' | 'cards') =>
      keys
        ? (presets.columnSets(view).find((c) => c.cols.join() === keys.join())?.name ??
          `${keys.length} ${view === 'cards' ? 'fields' : 'columns'}`)
        : null
    return [
      v.layout ?? null,
      v.layout === 'cards' ? set(v.fields, 'cards') : set(v.cols, 'table'),
      v.banners ? 'banners' : null,
    ]
      .filter(Boolean)
      .join(' · ')
  }
  const setFilter = (filter: Group) => push({ filter })
  const updateRule = (i: number, patch: Partial<Rule>) =>
    setFilter({
      ...st.filter,
      items: st.filter.items.map((it, j) => (j === i && !isGroup(it) ? { ...it, ...patch } : it)),
    })
  const addRule = () =>
    setFilter({ ...st.filter, items: [...st.filter.items, { f: 'open', op: 'lt', v: 400 }] })
  const removeRule = (i: number) =>
    setFilter({ ...st.filter, items: st.filter.items.filter((_, j) => j !== i) })
  const setMode = (mode: 'and' | 'or') => setFilter({ ...st.filter, mode })
  const defaultValue = (f: string, op: string): unknown => {
    const t = fields[f]!.type
    if (t === 'num') return op === 'between' ? [0, 500] : 400
    if (t === 'enum' || t === 'nips') return []
    if (t === 'bool') return true
    if (t === 'date') return '1h'
    return ''
  }
  const asList = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : [])
  /**
   * A value rule's choices (qol item 19): every value in the data, no cutoff, most common first with its count.
   * Enum fields keep their own order when it is fixed (state, access); NIPs order by frequency.
   */
  const valueOptions = (f: string): RichOption[] => {
    const fd = fields[f]!
    const n = new Map<string, number>()
    for (const r of relays) {
      const v = fd.get(r)
      for (const x of Array.isArray(v) ? v : [v]) if (x != null) n.set(String(x), (n.get(String(x)) ?? 0) + 1)
    }
    const keys =
      fd.type === 'nips'
        ? [...n.keys()].sort((a, b) => n.get(b)! - n.get(a)! || Number(a) - Number(b))
        : (fd.options?.(relays) ?? [...n.keys()])
    return keys.map((k) => ({ value: k, count: n.get(k) ?? 0 }))
  }
  const optionCache = new Map<string, RichOption[]>()
  const optionsOf = (f: string) => {
    let o = optionCache.get(f)
    if (!o) optionCache.set(f, (o = valueOptions(f)))
    return o
  }
  /** the rule's field picker (qol item 13): every filterable field, under the column picker's groups */
  const TYPE_DESC: Record<string, string> = {
    num: 'number',
    enum: 'one of a list',
    text: 'text',
    bool: 'yes / no',
    nips: 'nip list',
    date: 'time ago',
  }
  const fieldOptions: RichOption[] = Object.entries(fields).map(([k, f]) => {
    const g = columnByKey(k)?.group
    return {
      value: k,
      label: f.label,
      desc: TYPE_DESC[f.type],
      group: GROUPS.find((x) => x.key === g)?.label ?? 'other',
    }
  })
  fieldOptions.sort(
    (a, b) => GROUPS.findIndex((g) => g.label === a.group) - GROUPS.findIndex((g) => g.label === b.group),
  )
  const opOptions = (f: string): RichOption[] =>
    OPS[fields[f]!.type].map((op) => ({ value: op, label: OP_LABEL[op] ?? op }))
  /** the set chooser's choices: built-in and saved sets, each described by its fields */
  const setOptions = $derived(
    colSets.map((c) => ({
      value: c.id,
      label: c.name,
      group: c.builtin ? 'built-in' : 'yours',
      desc: c.cols.map((k) => columnByKey(k)?.label ?? k).join(', '),
    })),
  )
  /** the set the picker currently shows, if it is exactly one of them */
  const currentSet = $derived(colSets.find((c) => c.cols.join() === picked.join())?.id ?? '')

  // ---- create a preset (qol item 13 actions) ----
  /** "from current view": the filter as a preset and the columns (or card fields) as a set, one name */
  let viewForm = $state(false)
  let viewName = $state('')
  let viewMsg = $state('')
  /** "save this view": one preset that carries the filter and the view (layout, these columns or card fields,
      banners). Applying it later restores all of it; the presets manager can change or detach the view. */
  function saveView() {
    const n = viewName.trim()
    if (!n) return
    const filter = $state.snapshot(st.filter) as Group
    const view = currentView()
    const dup = presets.duplicateOf(filter, view)
    if (dup) return void (dupNote = { where: 'view', preset: dup })
    const p = presets.saveFilter(n, filter, view)
    presetList = presets.filters().map((p) => ({ ...p }))
    push({ preset: p.id })
    viewMsg = `saved view “${n}”: these filters, ${viewText(p.view)}. It's in the preset bar.`
    viewName = ''
    viewForm = false
  }
  /** "new filters…": a guided pass through the filter builder (pick fields, set conditions, name, save) */
  let guide: { filter: Group; preset: TableState['preset'] } | null = $state(null)
  let filterBtn: HTMLButtonElement | undefined = $state()
  const guideStep = $derived(!st.filter.items.length ? 1 : !presetName.trim() ? 2 : 3)
  function startGuide() {
    guide = { filter: $state.snapshot(st.filter) as Group, preset: st.preset }
    presetName = ''
    dupNote = null
    push({ filter: { mode: 'and', items: [] }, preset: null })
    pop = null
    if (filterBtn) placePop('filter', filterBtn)
    void tick().then(() =>
      document.querySelector<HTMLElement>('[role="combobox"][aria-label="pick a field"]')?.focus(),
    )
  }
  function cancelGuide() {
    const g = guide
    guide = null
    if (g) push({ filter: g.filter, preset: g.preset })
  }
  /** a NIP typed in that the data lacks (a new or rare one): 1–3 digits */
  const nipTyped = (t: string) => (/^\d{1,3}$/.test(t.trim()) ? String(Number(t.trim())) : null)
  /** a save (or an imported link) that matched an existing preset: shown with "open it" and "rename it" */
  let dupNote: {
    where: 'filter' | 'cols' | 'view'
    preset: FilterPreset | ColumnPreset
    /** "from current view": the set that matched too */
    set?: ColumnPreset
  } | null = $state(null)
  let notice = $state('')
  /** the presets manager's view picker: detach, the current view, or any table or card set */
  const viewOptions = $derived.by((): RichOption[] => {
    void setsVersion
    return [
      { value: 'none', label: 'filters only', group: 'view' },
      {
        value: 'current',
        label: 'the current view',
        desc: `${cards ? 'cards' : 'table'} · ${picked.length} ${pickerName}${st.banners ? ' · banners' : ''}`,
        group: 'view',
      },
      ...presets
        .columnSets('table')
        .map((c) => ({ value: c.id, label: `table · ${c.name}`, group: 'table column sets' })),
      ...presets
        .columnSets('cards')
        .map((c) => ({ value: c.id, label: `cards · ${c.name}`, group: 'card field sets' })),
    ]
  })
  function attachView(p: FilterPreset, v: string) {
    const set = [...presets.columnSets('table'), ...presets.columnSets('cards')].find((c) => c.id === v)
    const next: PresetView | null =
      v === 'none'
        ? null
        : v === 'current'
          ? currentView()
          : set
            ? set.view === 'cards'
              ? { layout: 'cards', fields: [...set.cols] }
              : { layout: 'table', cols: [...set.cols] }
            : (p.view ?? null)
    const clash = presets.attach(p.id, next)
    presetList = presets.filters().map((p) => ({ ...p }))
    pmMsg = clash ? `That would copy ${whose(clash)}; nothing changed.` : ''
    if (!clash && st.preset === p.id) applyPreset(p.id)
  }
  /** the presets manager's last word (an attachment refused as a copy) */
  let pmMsg = $state('')
  const whose = (p: { builtin?: boolean; name: string }) =>
    `${p.builtin ? 'the built-in' : 'your'} preset “${p.name}”`
  function openDup() {
    const d = dupNote
    if (!d) return
    if ('filter' in d.preset) push({ filter: d.preset.filter, preset: d.preset.id })
    else setPicked([...d.preset.cols])
    if (d.set) setPicked([...d.set.cols])
    dupNote = null
    viewForm = false
  }
  const dupName = (d: typeof dupNote) =>
    d?.where === 'filter' ? presetName : d?.where === 'view' ? viewName : colSetName
  function renameDup() {
    const d = dupNote
    const n = dupName(d).trim()
    if (!d || d.preset.builtin || !n) return
    presets.rename(d.preset.id, n)
    presetList = presets.filters().map((p) => ({ ...p }))
    setsVersion++
    if (d.set && !d.set.builtin) presets.rename(d.set.id, n)
    presetName = ''
    colSetName = ''
    viewName = ''
    dupNote = null
  }
  const savePreset = () => {
    if (!presetName.trim()) return
    const dup = presets.duplicateOf($state.snapshot(st.filter) as Group)
    if (dup) return void (dupNote = { where: 'filter', preset: dup })
    const p = presets.saveFilter(presetName, $state.snapshot(st.filter) as Group)
    presetList = presets.filters().map((p) => ({ ...p }))
    presetName = ''
    push({ preset: p.id })
    guide = null
    pop = null
  }
  const setPicked = (next: string[]) => push(cards ? { fields: next } : { cols: next })
  const toggleCol = (k: string) => {
    const cur = picked
    setPicked(cur.includes(k) ? cur.filter((c) => c !== k) : [...cur, k])
  }
  const moveCol = (k: string, by: number) => {
    const cur = [...picked]
    const i = cur.indexOf(k)
    const j = i + by
    if (i < 0 || j < 0 || j >= cur.length) return
    cur.splice(i, 1)
    cur.splice(j, 0, k)
    setPicked(cur)
  }
  /** move a shown column (or card field) to the first or last place */
  const moveColTo = (k: string, where: 'top' | 'bottom') => {
    const rest = picked.filter((c) => c !== k)
    if (k === 'host' || !picked.includes(k)) return
    // the relay column stays first in the table
    const head = !cards && rest[0] === 'host' ? ['host'] : []
    const body = head.length ? rest.slice(1) : rest
    setPicked(where === 'top' ? [...head, k, ...body] : [...head, ...body, k])
  }
  /** drag-and-drop reordering of the shown columns: the dragged key lands before the one it's dropped on */
  let dragKey = $state('')
  let dropKey = $state('')
  const dropCol = (target: string) => {
    const k = dragKey
    dragKey = dropKey = ''
    if (!k || k === target || k === 'host') return
    const cur = picked.filter((c) => c !== k)
    let i = cur.indexOf(target)
    if (i < 0) return
    if (!cards && i === 0 && cur[0] === 'host') i = 1
    cur.splice(i, 0, k)
    setPicked(cur)
  }
  /** the column picker's filter */
  let colQuery = $state('')
  const colMatch = (c: Column) => {
    const q = colQuery.trim().toLowerCase()
    return !q || `${c.label} ${c.title ?? ''} ${c.key}`.toLowerCase().includes(q)
  }
  const saveCols = () => {
    if (!colSetName.trim()) return
    const dup = presets.duplicateSetOf([...picked], cards ? 'cards' : 'table')
    if (dup) return void (dupNote = { where: 'cols', preset: dup })
    presets.saveColumns(colSetName, [...picked], cards ? 'cards' : 'table')
    setsVersion++
    colSetName = ''
  }
  /** Open a popover under its button (js/table.js › placeUnder): fixed, so a scrolling toolbar never clips it. */
  function openPop(which: NonNullable<typeof pop>, e: MouseEvent) {
    dupNote = null
    viewForm = false
    viewMsg = ''
    if (pop === which) {
      pop = null
      return
    }
    placePop(which, e.currentTarget as HTMLElement)
  }
  function placePop(which: NonNullable<typeof pop>, el: HTMLElement) {
    const r = cssRect(el) // layout px: popAt is the popover's inline top/left
    popAt = {
      top: Math.round(r.bottom + 6),
      left: Math.round(Math.max(8, Math.min(r.left, cssViewport().w - 448))),
    }
    pop = which
  }
  const selectedHere = $derived(
    selected.length ? shown.reduce((n, row) => n + Number(selectedSet.has(row.url)), 0) : 0,
  )
  function selectAll(on: boolean) {
    // Include every matching row, even outside the virtual window. Keep any
    // selections from other filters until the visitor explicitly clears them.
    const next = new Set(selected)
    for (const row of shown) {
      if (on) next.add(row.url)
      else next.delete(row.url)
    }
    selected = [...next]
  }
  const togglePause = () => {
    paused = !paused
    if (!paused) {
      applyQueue()
      paintRows($localMonitor, 'live')
    }
  }
  const applyQueue = () => {
    const q = [...queue.values()]
    queue.clear()
    if (q.length) applyPatches(q)
  }
  function receive(patches: RelayPatch[]) {
    if (!paused) return applyPatches(patches)
    for (const p of patches) {
      const key = relayKey(p.url)
      if (providers.has(key)) queue.set(key, queuedPatch(queue.get(key), p))
    }
  }
  /** Copy the link to this view, and say so where the visitor is looking (the button's own label). */
  let shareMsg = $state('')
  let shareTimer: ReturnType<typeof setTimeout> | undefined
  const share = async () => {
    const ok = await copyText(location.href)
    copied = ok
    shareMsg = ok ? 'link copied' : 'copy failed: use the address bar'
    clearTimeout(shareTimer)
    shareTimer = setTimeout(() => ((copied = false), (shareMsg = '')), 2200)
  }
  /** the relay whose url was just copied from its row or card */
  let copiedUrl = $state('')
  let copyTimer: ReturnType<typeof setTimeout> | undefined
  const copyUrl = async (url: string) => {
    if (!(await copyText(url))) return
    copiedUrl = url
    clearTimeout(copyTimer)
    copyTimer = setTimeout(() => (copiedUrl = ''), 1600)
  }
  /** a relay's NIP-11 name when it says more than the host does (not empty, not the host, not a placeholder) */
  const nameOf = (r: SnapshotRelay): string | null => {
    const n = r.name?.trim()
    if (!n || n.length > 80) return null
    const low = n.toLowerCase()
    if (low === r.host.toLowerCase() || /^unnamed\b/.test(low) || low === 'relay') return null
    return n
  }
  /** the row's or card's banner, faint behind its content, when the visitor turned banners on */
  const bannerOf = (r: SnapshotRelay) =>
    st.banners && r.banner ? cssRelayMedia(r.banner) || undefined : undefined
  /** Row click opens the relay through its link, so the client router (and its morph) handles it. */
  const openRow = (e: Event) => {
    if ((e.target as HTMLElement).closest('input, a, button')) return
    ;(e.target as HTMLElement).closest('tr')?.querySelector<HTMLAnchorElement>('a.host-link')?.click()
  }
  const rowKeys = (e: KeyboardEvent) => {
    const tr = (e.target as HTMLElement).closest('tr')
    if (!tr) return
    if (e.key === 'Enter' && e.target === tr) tr.querySelector<HTMLAnchorElement>('a.host-link')?.click()
    const step = e.key === 'j' || e.key === 'ArrowDown' ? 1 : e.key === 'k' || e.key === 'ArrowUp' ? -1 : 0
    if (step) {
      const sib = (step > 0 ? tr.nextElementSibling : tr.previousElementSibling) as HTMLElement | null
      if (sib && !sib.classList.contains('vspacer')) sib.focus()
      e.preventDefault()
    }
    if (e.key === 'x' && e.target === tr) tr.querySelector<HTMLInputElement>('td.chk input')?.click()
  }

  // whole numbers in the visitor's digit grouping (preferences › numbers)
  const fmtN = (v: number | null | undefined) => fmtNum(v, numMode())
  const fmtMs = (v: number | null) => (v == null ? '—' : fmtN(v))
  // the "last" column: compact relative age, or the time itself in the absolute and utc time styles
  let clock = $state(nowS())
  const ago = (t: number) => {
    const mode = timeMode()
    if (mode !== 'relative') return stamp(t * 1000, Date.now(), mode, true)
    const s = Math.max(0, clock - t)
    return s < 90
      ? `${s}s`
      : s < 5400
        ? `${Math.round(s / 60)}m`
        : s < 129600
          ? `${Math.round(s / 3600)}h`
          : `${Math.round(s / 86400)}d`
  }
  const tint = (url: string) => {
    const t = relayTint(url)
    return { h: String(t.h), j: t.j.toFixed(3) }
  }
  const CELL_OF: Record<string, string[]> = {
    state: ['state'],
    rtt: ['open', 'read', 'write'],
    nips: ['nips'],
    seenBy: ['seen'],
    lastSeen: ['last'],
    software: ['software'],
    requirements: ['access'],
    network: ['network'],
    cc: ['cc'],
  }

  // charts view
  const charts = $derived.by(() => {
    if (st.view !== 'charts') return null
    const opens = shown.map((r) => r.rtt.open).filter((v): v is number => !!v)
    return {
      hist: histogram(opens, { max: 2000, highlight: medianOpen }),
      fastest: fastest(shown, 8),
      share: softwareShare(shown),
      shareTotal: shown.length,
      cc: hbars(countBy(shown, (r) => (r.cc ? r.cc.toLowerCase() : null)).slice(0, 8)),
      nips: hbars(
        countBy(shown, (r) => r.nips.map(String))
          .slice(0, 8)
          .map((p) => ({ ...p, label: `nip-${p.label}` })),
      ),
    }
  })

  // the shown count lives in the status bar only (mockup shell.js › setStatusCount)
  $effect(() => {
    const n = shown.length
    for (const el of document.querySelectorAll<HTMLElement>('[data-shown-n]')) el.textContent = fmtN(n)
  })

  onMount(() => {
    // a link with table state wins; else the table opens as the visitor left it (url-state.ts › openingParams)
    const here = new URLSearchParams(location.search)
    const opening = openingParams(here, store, 'relays')
    st = initialState(opening)
    if (opening !== here) push({})
    const imp = presets.importParam(new URLSearchParams(location.search).get('import'))
    if (imp) {
      presetList = presets.filters().map((p) => ({ ...p }))
      push({ filter: imp.filter, preset: imp.id })
      if (imp.duplicate)
        notice = `This link's preset matches ${whose(imp)}, so that one is open; nothing new was saved.`
    }
    // Desktop cells have a fixed border-box height. Reading computed style inside estimateSize
    // used to force a style lookup per relay on every virtualizer measurement pass.
    let rowHeight = $state(28)
    const readRoot = () => {
      scheme = document.documentElement.dataset.scheme === 'light' ? 'light' : 'dark'
      relayColors = document.documentElement.hasAttribute('data-relay-colors')
      rowHeight = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--row-h')) || 28
    }
    readRoot()
    const so = new MutationObserver(readRoot)
    so.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-scheme', 'data-relay-colors', 'data-density'],
    })

    const mq = (q: string) => (typeof matchMedia === 'function' ? matchMedia(q) : null)
    const mqMobile = mq('(max-width: 839px)')
    const mqStacked = mq('(max-width: 559px)')
    const onMq = () => {
      mobile = !!mqMobile?.matches
      stacked = !!mqStacked?.matches
    }
    onMq()
    mqMobile?.addEventListener('change', onMq)
    mqStacked?.addEventListener('change', onMq)

    const v = new Virtualizer<HTMLDivElement, HTMLTableRowElement>({
      count: shown.length,
      getScrollElement: () => scrollEl ?? null,
      estimateSize: () => (stacked ? 66 : rowHeight),
      paddingStart: padStart,
      overscan: 12,
      observeElementRect,
      observeElementOffset,
      scrollToFn: elementScroll,
      measureElement: (el) => cssRect(el).height, // layout px, like scrollTop and the estimates
      onChange: (inst) => {
        items = inst.getVirtualItems()
        total = inst.getTotalSize()
      },
    })
    const cleanup = v._didMount()
    measure = (el: HTMLTableRowElement) => v.measureElement(el)
    const stopVirtualizer = $effect.root(() => {
      $effect(() => {
        void stacked
        v.setOptions({ ...v.options, count: shown.length, paddingStart: padStart })
        if (scrollEl) v._willUpdate()
        items = v.getVirtualItems()
        total = v.getTotalSize()
      })
      $effect(() => {
        void stacked
        void rowHeight
        v.measure()
      })
    })

    const flasher = createFlasher({
      mode: () => (document.documentElement.dataset.motion as 'full' | 'reduced' | 'off') ?? 'full',
      enabled: () => prefs().get('motion.flash') !== 'off',
    })
    // Flash the mounted viewport only. The virtualizer also renders a buffer
    // outside it, where an animation would be over before the user could see it.
    flashVisible = (changes) => {
      const host = scrollEl ?? cardsEl
      if (!host?.isConnected) return false
      let flashed = false
      for (const row of host.querySelectorAll<HTMLElement>('[data-url]')) {
        const url = row.dataset.url!
        const changed = changes.get(url)
        if (!changed) continue
        const i = Number(row.dataset.index)
        if (scrollEl && v.range && (i < v.range.startIndex || i > v.range.endIndex)) continue
        if (cardsEl) {
          const rect = row.getBoundingClientRect()
          if (rect.bottom < 0 || rect.top >= innerHeight) continue
        }
        const cells = changed.map((col) => row.querySelector<HTMLElement>(`[data-col="${col}"]`))
        flasher.flash(
          row,
          cells.filter((x): x is HTMLElement => !!x),
        )
        flashed ||= flasher.isFlashing(row)
        if (offscreen.get(url) === changed) offscreen.delete(url)
      }
      return flashed
    }
    const ageTimer = setInterval(() => {
      if (!document.hidden) clock = nowS()
    }, 1000)
    // screen readers hear the live changes at the visitor's level (preferences › live announcements)
    const announcer = appAnnouncer((k) => prefs().get(k))
    region(document)
    applyPatches = (patches, how) => {
      if (!how && orderHold.defers()) {
        // A refresh can include the entire directory. This wait only lasts
        // until the in-flight flash ends, so retain every row in the batch.
        deferred = [...deferred, ...patches]
        return
      }
      if (!how && deferred.length) {
        patches = [...deferred, ...patches] // oldest first: a newer report must win
        deferred = []
      }
      const heard: LiveChange[] = []
      const at = { multiplier: multiplier(), now: nowS() }
      let merged = false
      for (const p of patches) {
        const k = relayKey(p.url)
        const cur = providers.get(k)
        if (!cur) continue
        const { row, changed } = mergePatch(cur, p, at)
        if (row === cur || (!changed.length && !p.reports)) continue
        if (p.reports?.length) liveKeys.add(k)
        providers.set(k, row)
        merged = true
        if (changed.length)
          heard.push({ host: row.host, state: row.state, was: cur.state, open: row.rtt.open })
      }
      if (!how) announcer.report(heard)
      if (!merged) return
      // Place fresh results immediately, even when a live report beat the
      // initial lookup. A replay of already visible observations is a no-op
      // and must not move the row under the pointer or keyboard focus.
      if (how === 'caughtUp' && heard.length) thaw()
      providerRows = [...providers.values()]
      paintRows($localMonitor, how ?? 'live')
    }
    let stopLive = () => {}
    // the live reports come from the monitors the visitor chose on /monitors/, else the build's defaults
    const goLive = () => {
      stopLive()
      stopLive = () => {}
      const live = prefs().get('table.live') !== false
      const enabled = prefs().get('sources.enabled') as string[]
      if (live && enabled.includes('nip66') && liveRelays.length)
        stopLive = startLive(
          getRuntime(),
          liveRelays,
          receive,
          undefined,
          liveAuthors(prefs().get('monitors.selected'), defaultMonitors),
          () => ({ freqs, multiplier: multiplier() }),
        )
    }
    goLive()
    // NIP-66 freshness is judged in the browser with the visitor's multiplier and monitor choice. Rows only the
    // snapshot has seen are judged at the snapshot's time; rows the live layer refreshed, at now. API rows (no
    // per-monitor reports) were judged server-side and are left alone. Quiet: no flash, no announcement.
    const reJudge = () => {
      const rows = providerRows
      const chosen = (prefs().get('monitors.selected') as string[]) ?? []
      const only = chosen.length ? new Set(chosen.map((pk) => pk.slice(0, 8))) : null
      const wall = nowS()
      const at = (r: SnapshotRelay) => (liveKeys.has(relayKey(r.url)) ? wall : snapshotAt || wall)
      const next = rejudge(rows, multiplier(), at, only)
      if (next === rows) return
      applyPatches(
        next.flatMap((r, i) => (r === rows[i] ? [] : [{ url: r.url, state: r.state, seenBy: r.seenBy }])),
        'quiet',
      )
    }
    reJudge()
    // current state: the visitor's source order, each failure falling through (sources/state-chain.ts). NIP-66
    // answers with the reports since the snapshot; the API and CVM with the whole list, judged server-side.
    localMonitor.setCatalog(relays)
    let initialLocal = true
    const offLocal = localMonitor.subscribe((state) => {
      if (!paused) paintRows(state, initialLocal ? 'quiet' : 'live')
      initialLocal = false
    })
    let chainId = 0
    let lookup: AbortController | undefined
    let lastSync = 0
    const runChain = (periodic = false) => {
      const started = nowS()
      const p = prefs()
      const id = ++chainId
      lookup?.abort()
      if (p.get('table.live') === false) {
        localMonitor.useFallback(false)
        stateSource = sourceNote = ''
        return
      }
      const authors = liveAuthors(p.get('monitors.selected'), defaultMonitors)
      lookup = new AbortController()
      void runStateChain({
        signal: lookup.signal,
        order: p.get('sources.order') as string[],
        failover: p.get('sources.failover') !== false,
        enabled: p.get('sources.enabled') as string[],
        restBase,
        nip66: nip66Since(
          getRuntime().pool,
          liveRelays,
          authors,
          periodic && lastSync ? lastSync - 300 : snapshotAt || started - 3600,
          (evs) => patchesFrom30166(evs, nowS(), { freqs, multiplier: multiplier() }),
          verifyEvent,
        ),
        cvm,
        log: healthLog(),
      }).then((out) => {
        if (chainId !== id) return
        localMonitor.useFallback(out.source === 'local', out.confirmLocal)
        lastSync = out.source === 'nip66' ? started : 0
        stateSource = out.source
        snapshotNote = stateNote('snapshot', out.skipped)
        sourceNote = out.skipped.length || out.source === 'local' ? out.note : ''
        if (!out.patches.length) return
        // server-judged rows drop their per-monitor reports, so the visitor's multiplier never re-filters them
        const patches =
          out.source === 'rest' || out.source === 'cvm'
            ? out.patches.map((x) => ({ ...x, reports: [] }))
            : out.patches
        if (periodic) receive(patches)
        else applyPatches(patches, 'caughtUp')
      })
    }
    runChain()
    const retry = setInterval(() => {
      if (!document.hidden && prefs().get('table.live')) runChain(true)
    }, 5 * 60_000)
    const offSelection = prefs().subscribe((_, changed) => {
      if (
        changed.includes('monitors.selected') ||
        changed.includes('table.live') ||
        changed.includes('sources.enabled')
      )
        goLive()
      if (changed.includes('nip66.freshness') || changed.includes('monitors.selected')) reJudge()
      if (
        changed.includes('sources.order') ||
        changed.includes('sources.failover') ||
        changed.includes('sources.enabled') ||
        changed.includes('table.live') ||
        changed.includes('monitors.selected')
      )
        runChain()
    })
    return () => {
      stopVirtualizer()
      cleanup()
      chainId++
      lookup?.abort()
      clearInterval(retry)
      clearInterval(ageTimer)
      offLocal()
      orderHold.stop()
      offSelection()
      stopLive()
      so.disconnect()
      mqMobile?.removeEventListener('change', onMq)
      mqStacked?.removeEventListener('change', onMq)
    }
  })
  let measure: (el: HTMLTableRowElement) => void = () => {}
  /** Measure a rendered row (stacked rows vary in height); re-measure when it updates. */
  function measured(el: HTMLTableRowElement) {
    measure(el)
    return { update: () => measure(el) }
  }
</script>

{#snippet listButtons(url: string)}
  {@const saved = favorites.size > 0 && favorites.has(listAddress(url) ?? '')}
  <span class="relay-actions">
    <button
      type="button"
      class={['iconbtn xs copy-url', copiedUrl === url && 'done']}
      title={copiedUrl === url ? 'copied' : 'copy relay url'}
      aria-label={copiedUrl === url ? `copied ${url}` : `copy ${url}`}
      onclick={() => copyUrl(url)}><UiIcon name={copiedUrl === url ? 'check' : 'copy'} /></button
    >
    <AddButton {url} />
    <button
      type="button"
      class="iconbtn xs favorite"
      disabled={saved}
      data-add-favorites={url}
      popovertarget="account-loading"
      title={saved ? 'in favorites · edit with +' : 'add to favorites'}
      aria-label={saved ? `${url} is in favorites` : `add ${url} to favorites`}
      aria-haspopup="dialog"><UiIcon name="favorite" /></button
    >
  </span>
{/snippet}

{#snippet selectAllBox()}
  <input
    type="checkbox"
    aria-label="select all matching relays"
    title="select all matching relays"
    disabled={!shown.length}
    checked={!!shown.length && selectedHere === shown.length}
    indeterminate={selectedHere > 0 && selectedHere < shown.length}
    onchange={(e) => selectAll(e.currentTarget.checked)}
  />
{/snippet}

{#snippet rowBox(r: SnapshotRelay)}
  <td class="chk"
    ><input
      type="checkbox"
      aria-label={`select ${r.host}`}
      checked={selectedSet.has(r.url)}
      onchange={(e) =>
        (selected = e.currentTarget.checked ? [...selected, r.url] : selected.filter((u) => u !== r.url))}
    /></td
  >
{/snippet}

<div class="app-head">
  <div class="app-row">
    <h1 class="px-h1 app-title" data-reveal="0">relays</h1>
    <div class="preset-bar" role="group" aria-label="presets">
      <PresetChips presets={pinned} {counts} active={st.preset} dirty={!presetClean} apply={applyPreset} />
      <div class="anchor">
        <button
          class="chip ghost"
          aria-label="manage presets"
          title="rename, reorder, pin, share, delete"
          aria-expanded={pop === 'presets'}
          onclick={(e) => openPop('presets', e)}>⋯</button
        >
      </div>
    </div>
    <span class="spacer"></span>
    <div class="seg-ctl" role="group" aria-label="view">
      {#each VIEWS as v (v)}
        <button aria-pressed={st.view === v} onclick={() => setView(v)}>{v}</button>
      {/each}
    </div>
  </div>
  <div class="app-row">
    {#if stacked && st.view === 'table'}{@render selectAllBox()}{/if}
    <label class="search-field sm"
      ><UiIcon name="search" /><input
        type="search"
        placeholder="search…"
        aria-label="search relays"
        value={st.q}
        oninput={(e) => push({ q: e.currentTarget.value.slice(0, 128) })}
      /></label
    >
    <div class="chips filter-chips" aria-label="active filters">
      {#if st.filter.mode === 'or' && st.filter.items.length > 1}<span class="muted or-tag">any:</span>{/if}
      {#each st.filter.items as it, i (i)}
        {@const label = isGroup(it)
          ? `any of: ${it.items.map((x) => (isGroup(x) ? '(…)' : ruleText(x, fields[x.f]?.label))).join(' / ')}`
          : ruleText(it, fields[it.f]?.label)}
        <span class={['chip', 'filter', isGroup(it) && 'group']}
          ><button class="chip-edit" title="edit" onclick={(e) => openPop('filter', e)}>{label}</button
          ><button class="iconbtn x" aria-label={`remove ${label}`} onclick={() => removeRule(i)}
            ><UiIcon name="x" /></button
          ></span
        >
      {/each}
      <div class="anchor">
        <button
          bind:this={filterBtn}
          class="btn ghost sm"
          aria-haspopup="dialog"
          aria-expanded={pop === 'filter'}
          onclick={(e) => openPop('filter', e)}
          ><UiIcon name="filter" />{st.filter.items.length ? 'edit' : 'filter'}</button
        >
      </div>
    </div>
    <span class="spacer"></span>
    <button class="btn live queue-btn" hidden={!queue.size} onclick={applyQueue}
      >{queue.size} {queue.size === 1 ? 'update' : 'updates'} — apply</button
    >
    <button
      class="btn ghost sm"
      aria-pressed={paused}
      title="pause live updates in the table"
      onclick={togglePause}
      ><UiIcon name={paused ? 'play' : 'pause'} /><span class="lbl">{paused ? 'resume' : 'pause'}</span
      ></button
    >
    {#if st.view === 'table' || st.view === 'cards'}
      <button
        class="btn ghost sm"
        aria-pressed={st.banners}
        title={st.banners
          ? 'hide relay banners behind rows'
          : "show each relay's banner faintly behind its row"}
        onclick={() => push({ banners: !st.banners })}
        ><UiIcon name="image" /><span class="lbl">banners</span></button
      >
    {/if}
    <div class="anchor">
      <button
        class="btn ghost sm"
        aria-label={pickerName}
        title={cards ? 'fields shown on each card' : 'columns'}
        aria-expanded={pop === 'cols'}
        onclick={(e) => openPop('cols', e)}
        ><UiIcon name="cols" /><span class="lbl">{pickerName}</span></button
      >
    </div>
    <button
      class={['btn ghost sm share-btn', copied && 'done']}
      aria-label={shareMsg || 'copy link to this view'}
      title={shareMsg || 'copy link to this view'}
      onclick={share}
      ><UiIcon name={copied ? 'check' : 'share'} />{#if shareMsg}<span class="share-msg" role="status"
          >{shareMsg}</span
        >{/if}</button
    >
  </div>
  {#if sourceNote}
    <!-- the current-state chain passed over a source ahead of the one serving: say which, and why -->
    <p class="muted note src-note" data-state-source={showSnapshot ? 'snapshot' : stateSource} role="status">
      {showSnapshot ? snapshotNote : sourceNote}
      {#if stateSource === 'local'}
        · <a href="/monitors/local/">view local tests</a>{/if}
    </p>
  {/if}
</div>

{#if pop === 'filter'}
  <div
    class="popover drop fb-pop"
    role="dialog"
    aria-label="filter builder"
    style:top={`${popAt.top}px`}
    style:left={`${popAt.left}px`}
  >
    <div class="pop-head">
      <h3 class="px-label">{guide ? 'new preset' : 'filter'}</h3>
      <span class="spacer"></span><span class="muted">{fmtN(shown.length)} match</span>
    </div>
    {#if guide}
      <div class="fb-guide" role="group" aria-label="new preset steps">
        <ol>
          {#each ['pick a field', 'set its condition', 'name it and save'] as t, k (t)}
            <li aria-current={guideStep === k + 1 ? 'step' : undefined} class={[guideStep > k + 1 && 'done']}>
              {t}
            </li>
          {/each}
        </ol>
        <button class="btn ghost xs" onclick={cancelGuide}>cancel</button>
      </div>
    {/if}
    <div class="fb-group">
      <div class="fb-mode">
        <span class="muted">match</span>
        <div class="seg-ctl xs" role="group" aria-label="match">
          <button aria-pressed={st.filter.mode === 'and'} onclick={() => setMode('and')}>all</button>
          <button aria-pressed={st.filter.mode === 'or'} onclick={() => setMode('or')}>any</button>
        </div>
        <span class="muted">of these</span>
      </div>
      {#each st.filter.items as it, i (i)}
        {#if isGroup(it)}
          <div class="fb-group nested">
            <div class="fb-mode">
              <span class="muted">any group: {countRules(it)} rules</span>
              <button class="iconbtn xs" aria-label="remove group" onclick={() => removeRule(i)}
                ><UiIcon name="x" /></button
              >
            </div>
          </div>
        {:else}
          {@const fd = fields[it.f]!}
          <div class="fb-rule">
            <RichSelect
              label="field"
              options={fieldOptions}
              value={it.f}
              onchange={(f) => {
                const op = OPS[fields[f]!.type][0]!
                updateRule(i, { f, op, v: defaultValue(f, op) })
              }}
            />
            <RichSelect
              label="operator"
              options={opOptions(it.f)}
              value={it.op}
              onchange={(op) =>
                updateRule(
                  i,
                  (op === 'between') !== (it.op === 'between') ? { op, v: defaultValue(it.f, op) } : { op },
                )}
            />
            {#if fd.type === 'num'}
              {#if it.op === 'between'}
                <span class="row"
                  ><input
                    class="in xs num"
                    type="number"
                    aria-label="value"
                    value={asList(it.v)[0] ?? ''}
                    oninput={(e) =>
                      updateRule(i, { v: [Number(e.currentTarget.value), asList(it.v).map(Number)[1] ?? 0] })}
                  />–<input
                    class="in xs num"
                    type="number"
                    aria-label="upper value"
                    value={asList(it.v)[1] ?? ''}
                    oninput={(e) =>
                      updateRule(i, { v: [asList(it.v).map(Number)[0] ?? 0, Number(e.currentTarget.value)] })}
                  /></span
                >
              {:else}
                <input
                  class="in xs num"
                  type="number"
                  aria-label="value"
                  value={String(it.v ?? '')}
                  oninput={(e) => updateRule(i, { v: Number(e.currentTarget.value) })}
                />
              {/if}
            {:else if fd.type === 'bool'}
              <div class="seg-ctl xs" role="group" aria-label="value">
                <button aria-pressed={it.v === true} onclick={() => updateRule(i, { v: true })}>yes</button>
                <button aria-pressed={it.v === false} onclick={() => updateRule(i, { v: false })}>no</button>
              </div>
            {:else if fd.type === 'enum' || fd.type === 'nips'}
              {@const opts = optionsOf(it.f)}
              <RichSelect
                mode="inline"
                label={`${fd.label} values`}
                options={opts}
                value={asList(it.v)}
                filterable={opts.length > 6 || fd.type === 'nips'}
                placeholder={fd.type === 'nips' ? 'filter or add: 50, 59' : `filter ${fd.label}…`}
                custom={fd.type === 'nips' ? nipTyped : undefined}
                onchange={(v) => updateRule(i, { v: fd.type === 'nips' ? v.map(Number) : v })}
              />
            {:else}
              <input
                class="in xs"
                aria-label="value"
                maxlength="64"
                placeholder={it.op === 'glob'
                  ? '*.nostr.* (wildcards: * ?)'
                  : fd.type === 'date'
                    ? '6h, 2d'
                    : 'text'}
                value={String(it.v ?? '')}
                oninput={(e) => updateRule(i, { v: e.currentTarget.value.slice(0, 64) })}
              />
            {/if}
            <button class="iconbtn xs" aria-label="remove rule" onclick={() => removeRule(i)}
              ><UiIcon name="x" /></button
            >
          </div>
        {/if}
      {/each}
      <div class="fb-add">
        {#if guide && !st.filter.items.length}
          <RichSelect
            label="pick a field"
            placeholder="pick a field…"
            options={fieldOptions}
            value=""
            onchange={(f) => {
              const op = OPS[fields[f]!.type][0]!
              setFilter({ ...st.filter, items: [{ f, op, v: defaultValue(f, op) }] })
            }}
          />
        {:else}
          <button class="btn ghost xs" onclick={addRule}><UiIcon name="plus" />rule</button>
        {/if}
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
      {#if dupNote?.where === 'filter'}{@render dupBox()}{/if}
      <span class="spacer"></span>
      <button class="btn ghost xs" onclick={() => setFilter({ ...st.filter, items: [] })}>clear</button>
      <button class="btn xs" onclick={() => (pop = null)}>done</button>
    </div>
  </div>
{:else if pop === 'presets'}
  <div
    class="popover drop pm-pop"
    role="dialog"
    aria-label="presets"
    style:top={`${popAt.top}px`}
    style:left={`${popAt.left}px`}
  >
    <div class="pop-head">
      <h3 class="px-label">presets</h3>
      <span class="spacer"></span><span class="muted">pinned ones show in the bar</span>
    </div>
    <p class="muted pm-intro">
      A preset picks relays (its filters). Give one of yours a view and it also opens in that layout with
      those columns or card fields.
    </p>
    <div class="pm-list">
      {#each presetList as p, i (p.id)}
        <div class={['pm-row', st.preset === p.id && 'active']}>
          <button
            class="toggle"
            role="switch"
            aria-checked={p.pinned}
            aria-label={`pin ${p.name}`}
            title="pin to the bar"
            disabled={p.builtin}
            onclick={() => {
              presets.pin(p.id, !p.pinned)
              presetList = presets.filters().map((p) => ({ ...p }))
            }}
          ></button>
          {#if p.builtin}
            <span class="pm-name">{p.name}<span class="faint"> · built-in</span></span>
          {:else}
            <input
              class="in xs pm-name"
              value={p.name}
              maxlength="40"
              aria-label={`rename ${p.name}`}
              onchange={(e) => {
                presets.rename(p.id, e.currentTarget.value.trim() || p.name)
                presetList = presets.filters().map((p) => ({ ...p }))
              }}
            />
          {/if}
          <span class="faint pm-n">{countRules(p.filter)} rule{countRules(p.filter) === 1 ? '' : 's'}</span>
          <button
            class="iconbtn xs"
            aria-label="move up"
            disabled={i === 0 || p.builtin}
            onclick={() => {
              presets.move(p.id, -1)
              presetList = presets.filters().map((p) => ({ ...p }))
            }}>↑</button
          >
          <button
            class="iconbtn xs"
            aria-label="move down"
            disabled={i === presetList.length - 1 || p.builtin}
            onclick={() => {
              presets.move(p.id, 1)
              presetList = presets.filters().map((p) => ({ ...p }))
            }}>↓</button
          >
          <button
            class="iconbtn xs"
            aria-label="copy share link"
            title="copy a link that imports this preset"
            onclick={() =>
              navigator.clipboard
                ?.writeText(presets.exportUrl(p.id, location.origin + location.pathname) ?? '')
                .catch(() => {})}><UiIcon name="share" /></button
          >
          {#if p.builtin}<span></span>{:else}
            <button
              class="iconbtn xs"
              aria-label={`delete ${p.name}`}
              onclick={() => {
                presets.remove(p.id)
                presetList = presets.filters().map((p) => ({ ...p }))
              }}><UiIcon name="x" /></button
            >
          {/if}
          <div class="pm-view">
            <span class="faint">view</span>
            {#if p.builtin}
              <span class="muted">{viewText(p.view)}</span>
            {:else}
              <RichSelect
                label={`view attached to ${p.name}`}
                options={viewOptions}
                value=""
                placeholder={viewText(p.view)}
                onchange={(v) => attachView(p, v)}
              />
            {/if}
          </div>
        </div>
      {/each}
    </div>
    {#if pmMsg}<p class="muted pm-msg" role="status">{pmMsg}</p>{/if}
    {#if mySets.length}
      <div class="pop-head pm-sets-head"><h3 class="px-label">your column and field sets</h3></div>
      <div class="pm-list pm-sets">
        {#each mySets as c (c.id)}
          <div class="pm-set">
            <span class="faint">{c.view === 'cards' ? 'cards' : 'table'}</span>
            <input
              class="in xs pm-name"
              value={c.name}
              maxlength="40"
              aria-label={`rename set ${c.name}`}
              onchange={(e) => {
                presets.rename(c.id, e.currentTarget.value.trim() || c.name)
                setsVersion++
              }}
            />
            <span class="faint pm-n">{c.cols.length}</span>
            <button
              class="iconbtn xs"
              aria-label={`delete set ${c.name}`}
              onclick={() => {
                presets.remove(c.id)
                setsVersion++
              }}><UiIcon name="x" /></button
            >
          </div>
        {/each}
      </div>
    {/if}
    <div class="pop-foot">
      <span class="muted">presets live in this browser (export with the share link)</span>
      <span class="spacer"></span>
      <button class="btn xs" onclick={() => (pop = null)}>done</button>
    </div>
  </div>
{:else if pop === 'cols'}
  <div
    class="popover drop cp-pop"
    role="dialog"
    aria-label={pickerName}
    data-picker={cards ? 'fields' : 'columns'}
    style:top={`${popAt.top}px`}
    style:left={`${popAt.left}px`}
  >
    <div class="pop-head">
      <h3 class="px-label">{cards ? 'card fields' : 'columns'}</h3>
      <span class="spacer"></span>
      <RichSelect
        label={cards ? 'field set' : 'column set'}
        options={setOptions}
        value={currentSet}
        placeholder="choose a set…"
        actionsLabel="create preset"
        actions={[
          {
            id: 'from-view',
            label: 'save this view as a preset',
            desc: `this filter (${countRules(st.filter)} rule${countRules(st.filter) === 1 ? '' : 's'}), layout and ${pickerName}, in one preset`,
            run: () => {
              viewForm = true
              viewMsg = ''
              dupNote = null
              void tick().then(() =>
                document.querySelector<HTMLElement>('[aria-label="new preset name"]')?.focus(),
              )
            },
          },
          {
            id: 'new-filters',
            label: 'new preset from filters…',
            desc: 'pick fields, set conditions, name it, save',
            run: startGuide,
          },
        ]}
        onchange={(id) => {
          const c = colSets.find((x) => x.id === id)
          if (c) setPicked([...c.cols])
        }}
      />
    </div>
    {#if viewForm}
      <form
        class="cp-create"
        aria-label="create preset from current view"
        onsubmit={(e) => {
          e.preventDefault()
          saveView()
        }}
      >
        <span class="muted"
          >save this view: the filters ({countRules(st.filter)} rule{countRules(st.filter) === 1 ? '' : 's'}),
          the
          {cards ? 'cards' : 'table'} layout and these {pickerName}{st.banners ? ', with banners' : ''}, as</span
        >
        <input
          class="in xs"
          aria-label="new preset name"
          maxlength="40"
          placeholder="name"
          bind:value={viewName}
        />
        <button class="btn primary xs" type="submit" disabled={!viewName.trim()}>create</button>
        <button class="btn ghost xs" type="button" onclick={() => ((viewForm = false), (dupNote = null))}
          >cancel</button
        >
        {#if dupNote?.where === 'view'}{@render dupBox()}{/if}
      </form>
    {/if}
    {#if viewMsg}<p class="muted cp-made" role="status">{viewMsg}</p>{/if}
    {#snippet colRow(c: Column, on: boolean)}
      {@const movable = on && c.key !== 'host'}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        class={['cp-row', !on && 'off', dragKey === c.key && 'dragging', dropKey === c.key && 'over']}
        data-col-key={c.key}
        draggable={movable && !colQuery.trim()}
        ondragstart={(e) => {
          dragKey = c.key
          e.dataTransfer?.setData('text/plain', c.key)
          if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
        }}
        ondragover={(e) => {
          if (!on || !dragKey) return
          e.preventDefault()
          dropKey = c.key
        }}
        ondragleave={() => dropKey === c.key && (dropKey = '')}
        ondrop={(e) => {
          e.preventDefault()
          dropCol(c.key)
        }}
        ondragend={() => (dragKey = dropKey = '')}
      >
        <span
          class={['grip', movable && 'live']}
          title={movable ? 'drag to reorder' : undefined}
          aria-hidden="true"
          >{#if movable}<UiIcon name="grip" />{/if}</span
        >
        <label class="row grow" title={c.title}
          ><input
            type="checkbox"
            checked={on}
            disabled={c.key === 'host'}
            onchange={() => toggleCol(c.key)}
          />{c.label}{#if c.unit}<span class="faint">{` ${c.unit}`}</span>{/if}</label
        >
        {#if movable}
          <div class="cp-move" role="group" aria-label={`${c.label} order`}>
            <button
              class="iconbtn xs"
              aria-label={`move ${c.label} to the top`}
              title="move to the top"
              onclick={() => moveColTo(c.key, 'top')}><UiIcon name="top" /></button
            >
            <button
              class="iconbtn xs"
              aria-label={`move ${c.label} up`}
              title="move up"
              onclick={() => moveCol(c.key, -1)}><UiIcon name="up" /></button
            >
            <button
              class="iconbtn xs"
              aria-label={`move ${c.label} down`}
              title="move down"
              onclick={() => moveCol(c.key, 1)}><UiIcon name="down" /></button
            >
            <button
              class="iconbtn xs"
              aria-label={`move ${c.label} to the bottom`}
              title="move to the bottom"
              onclick={() => moveColTo(c.key, 'bottom')}><UiIcon name="bottom" /></button
            >
          </div>
        {:else}<span></span>{/if}
      </div>
    {/snippet}
    <label class="search-field sm cp-filter"
      ><UiIcon name="search" /><input
        type="search"
        placeholder={`filter ${pickerName}…`}
        aria-label={`filter ${pickerName}`}
        bind:value={colQuery}
      /></label
    >
    <div class="cp-list">
      <div class="cp-group px-label" role="presentation">shown</div>
      {#if cards}<div class="cp-fixed faint">
          identity is fixed on every card: icon, name, relay, state
        </div>{/if}
      {#each pickedCols.filter(colMatch) as c (c.key)}
        {@render colRow(c, true)}
      {/each}
      {#each COLUMN_GROUPS as g (g.key)}
        {@const off = g.columns.filter(
          (c) => !picked.includes(c.key) && !(cards && CARD_FIXED.includes(c.key)) && colMatch(c),
        )}
        {#if off.length}
          <div class="cp-group px-label" role="presentation" data-group={g.key}>{g.label}</div>
          {#each off as c (c.key)}{@render colRow(c, false)}{/each}
        {/if}
      {/each}
    </div>
    <div class="pop-foot">
      <input
        class="in xs"
        placeholder="set name"
        aria-label={cards ? 'field set name' : 'column set name'}
        maxlength="40"
        bind:value={colSetName}
      />
      <button class="btn primary xs" onclick={saveCols} disabled={!colSetName.trim()}>save set</button>
      {#if dupNote?.where === 'cols'}{@render dupBox()}{/if}
      <span class="spacer"></span>
      <button class="btn ghost xs" onclick={() => push(cards ? { fields: null } : { cols: null })}
        >reset to default</button
      >
    </div>
  </div>
{/if}

{#snippet dupBox()}
  {#if dupNote}
    <div class="dup-note" role="status" data-dup={dupNote.preset.id}>
      <span
        >This matches {whose(dupNote.preset)}{#if dupNote.set}{` and ${whose(dupNote.set)}`}{/if}; it was not
        saved again.</span
      >
      <button class="btn xs" onclick={openDup}>open it</button>
      {#if !dupNote.preset.builtin}<button
          class="btn ghost xs"
          onclick={renameDup}
          disabled={!dupName(dupNote).trim()}>rename it to “{dupName(dupNote).trim()}”</button
        >{/if}
    </div>
  {/if}
{/snippet}
{#if notice}
  <p class="dup-note banner" role="status">
    <span>{notice}</span><button class="btn ghost xs" onclick={() => (notice = '')}>dismiss</button>
  </p>
{/if}

<div class="viewhost" data-view={st.view}>
  {#if st.view === 'table'}
    <div class="table-wrap" bind:this={scrollEl} data-testid="relays-scroll" data-reveal="2">
      <table class="dt" aria-label="relays" aria-rowcount={shown.length + 1}>
        {#if !stacked}
          <colgroup
            ><col class="chk-col" />{#each cols as c (c.key)}<col />{/each}</colgroup
          >
          <thead>
            <tr>
              <th class="chk" scope="col" data-reveal="1">{@render selectAllBox()}</th>
              {#each cols as c (c.key)}
                {@const sorted = st.sort?.key === c.key}
                <th
                  data-reveal="1"
                  scope="col"
                  class:num={c.num}
                  aria-sort={sorted ? (st.sort!.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                  tabindex="0"
                  onclick={() => sortBy(c.key)}
                  onkeydown={(e) => e.key === 'Enter' && sortBy(c.key)}
                  >{c.label}{#if c.unit}<span class="th-unit">{` ${c.unit}`}</span>{/if}{#if sorted}<span
                      class="arr">{st.sort!.dir === 'asc' ? '↑' : '↓'}</span
                    >{/if}</th
                >
              {/each}
            </tr>
          </thead>
        {/if}
        <!-- row click and j/k are shortcuts: every row has a real link -->
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <tbody
          onclick={openRow}
          onkeydown={rowKeys}
          onpointerover={enterRows}
          onpointerleave={leaveRows}
          onfocusout={leaveFocus}
        >
          {#if padTop}<tr class="vspacer" aria-hidden="true"
              ><td {colspan} style:height={`${padTop}px`}></td></tr
            >{/if}
          {#each items as it (shown[it.index]?.url ?? it.key)}
            {@const r = shown[it.index]}
            {#if r}
              {@const t = tint(r.url)}
              {#if stacked}
                <tr
                  data-reveal="2"
                  tabindex="-1"
                  class:offline={r.state === 'offline'}
                  class:selected={selectedSet.has(r.url)}
                  data-key={relayKey(r.url)}
                  data-url={r.url}
                  data-index={it.index}
                  aria-rowindex={it.index + 2}
                  class:has-banner={!!bannerOf(r)}
                  style:--banner={bannerOf(r)}
                  use:measured
                >
                  {@render rowBox(r)}
                  <td class="mrow"
                    ><a href={relayPath(r.url)} class="host-link m1 rc" style:--rc-h={t.h} style:--rc-j={t.j}
                      ><RelayMark url={r.url} icon={r.icon} /><span class="ellipsis grow"
                        >{#if nameOf(r)}<b class="relay-title">{nameOf(r)}</b>
                        {/if}{r.host}</span
                      ><span class="state {r.state}">{r.state}</span></a
                    >
                    <div class="m2">
                      <span class="ellipsis grow"
                        ><span data-col="open">{fmtMs(r.rtt.open)}</span> ms · {r.software.family ??
                          'unknown'} ·
                        {(r.cc ?? '—').toLowerCase()} · {r.seenBy}/{checkers}</span
                      >
                      {@render listButtons(r.url)}
                    </div></td
                  >
                </tr>
              {:else}
                <tr
                  data-reveal="2"
                  tabindex="-1"
                  class:offline={r.state === 'offline'}
                  class:selected={selectedSet.has(r.url)}
                  data-key={relayKey(r.url)}
                  data-url={r.url}
                  data-index={it.index}
                  aria-rowindex={it.index + 2}
                  style:--rc-h={t.h}
                  style:--rc-j={t.j}
                  class:has-banner={!!bannerOf(r)}
                  style:--banner={bannerOf(r)}
                >
                  {@render rowBox(r)}
                  {#each cols as c (c.key)}
                    <td class={[c.num && 'num', c.key === 'host' && 'host']} data-col={c.key}>
                      {#if c.key === 'host'}<span class="row relay-name-actions"
                          ><a
                            href={relayPath(r.url)}
                            class="host-link rc"
                            style:--rc-h={t.h}
                            style:--rc-j={t.j}
                            ><RelayMark url={r.url} icon={r.icon} /><span class="ellipsis host-name"
                              >{#if nameOf(r) && !cols.some((x) => x.key === 'name')}<b class="relay-title"
                                  >{nameOf(r)}</b
                                >
                              {/if}{r.host}</span
                            ></a
                          >
                          {@render listButtons(r.url)}</span
                        >
                      {:else if c.key === 'state'}<span class="state {r.state}">{r.state}</span>
                      {:else if c.key === 'open'}{fmtMs(r.rtt.open)}
                      {:else if c.key === 'read'}{fmtMs(r.rtt.read)}
                      {:else if c.key === 'write'}{fmtMs(r.rtt.write)}
                      {:else if c.key === 'software'}{#if r.software.family}<span
                            >{r.software.family}
                            <span class="sub">{(r.software.version ?? '').slice(0, 10)}</span></span
                          >{:else}<span class="faint">—</span>{/if}
                      {:else if c.key === 'nips'}{r.nips.length}
                      {:else if c.key === 'cc'}{(r.cc ?? '—').toLowerCase()}
                      {:else if c.key === 'operator'}{#if r.operator}<span class="ellipsis op-name"
                            >{r.operator}</span
                          >{:else}<span class="faint">—</span>{/if}
                      {:else if c.key === 'access'}{#if r.requirements.payment}<span class="badge warn"
                            >paid</span
                          >{:else if r.requirements.auth}<span class="badge">auth</span>{:else}<span
                            class="badge-quiet">open</span
                          >{/if}
                      {:else if c.key === 'uptime'}<UptimeCell
                          pct={r.uptime30d}
                          days={r.uptimeDays}
                          deferHits
                        />
                      {:else if c.key === 'seen'}{#if localResult($localMonitor, r.url)}<a
                            href="/monitors/local/"
                            title="checked by local tests">{r.seenBy}/{checkers}</a
                          >{:else}{r.seenBy}/{checkers}{/if}
                      {:else if c.key === 'last'}{ago(r.lastSeen)}
                      {:else if c.fmt?.(r) != null}{c.fmt(r)}{#if c.unit && c.unit !== 'ms'}{c.unit}{/if}
                      {:else}<span class="faint" title={c.empty}>—</span>
                      {/if}
                    </td>
                  {/each}
                </tr>
              {/if}
            {/if}
          {/each}
          {#if padBottom}<tr class="vspacer" aria-hidden="true"
              ><td {colspan} style:height={`${padBottom}px`}></td></tr
            >{/if}
          {#if !shown.length}
            <tr
              ><td {colspan}
                ><div class="empty">
                  <div>no relays match these filters.</div>
                  <button
                    class="btn"
                    onclick={() => push({ filter: { mode: 'and', items: [] }, preset: 'all', q: '' })}
                    >clear filters</button
                  >
                </div></td
              ></tr
            >
          {/if}
        </tbody>
      </table>
    </div>
  {:else if st.view === 'cards'}
    <div class="scrollpane">
      <div
        class="cards"
        role="presentation"
        bind:this={cardsEl}
        onpointerover={enterRows}
        onpointerleave={leaveRows}
        onfocusout={leaveFocus}
      >
        {#each shown.slice(0, 90) as r (r.url)}
          {@const t = tint(r.url)}
          <div class="relay-card-wrap" data-reveal="2">
            <a
              class={['card', bannerOf(r) && 'has-banner']}
              href={relayPath(r.url)}
              data-url={r.url}
              data-key={relayKey(r.url)}
              style:--rc-h={t.h}
              style:--rc-j={t.j}
              style:--banner={bannerOf(r)}
            >
              <div class="top">
                <RelayMark url={r.url} icon={r.icon} cls="ident card-mark" /><span class="grow card-id rc"
                  >{#if nameOf(r)}<b class="relay-title ellipsis">{nameOf(r)}</b>{/if}<span class="ellipsis"
                    >{r.host}</span
                  ></span
                ><span class="state {r.state}">{r.state}</span>
              </div>
              {#if picked.includes('description')}<div class="desc" data-field="description">
                  {r.description || 'no description in NIP-11.'}
                </div>{/if}
              {#if cardList.length}
                <dl class={['card-fields', cardList.length <= 3 && 'few']}>
                  {#each cardList as c (c.key)}
                    {#if c.key === 'uptime'}
                      <div class="cf wide" data-field="uptime">
                        <dt>{c.label}</dt>
                        <dd><UptimeCell pct={r.uptime30d} days={r.uptimeDays} deferHits /></dd>
                      </div>
                    {:else}
                      {@const v = cardValue(c, r)}
                      <div class="cf" data-field={c.key}>
                        <dt>{c.label}</dt>
                        <dd
                          class={[c.num && 'num', v == null && 'faint']}
                          data-col={c.key}
                          data-k={c.key}
                          title={v == null ? c.empty : v}
                        >
                          {v ?? '—'}
                        </dd>
                      </div>
                    {/if}
                  {/each}
                </dl>
              {/if}
            </a>
            {@render listButtons(r.url)}
          </div>
        {/each}
      </div>
    </div>
  {:else if st.view === 'charts' && charts}
    <div class="scrollpane pad">
      <div class="grid-2">
        <div class="panel" data-reveal="2">
          <div class="panel-head">
            <h2 class="px-label">open rtt distribution</h2>
            <span class="end">ms · median {fmtN(medianOpen)}</span>
          </div>
          <svg
            class="chart"
            viewBox={`0 0 ${charts.hist.w} ${charts.hist.hgt + 18}`}
            role="img"
            aria-label="open rtt histogram (ms)"
          >
            {#each charts.hist.bars as b, i (i)}
              <rect class={['bar', !b.hi && 'dim']} x={b.x} y={b.y} width={b.w} height={b.h} />
            {/each}
            <line
              class="axis"
              x1="0"
              x2={charts.hist.w}
              y1={charts.hist.hgt + 0.5}
              y2={charts.hist.hgt + 0.5}
            />
            {#each charts.hist.ticks as tk (tk.x)}<text x={tk.x} y={charts.hist.hgt + 14}>{tk.label}</text
              >{/each}
          </svg>
        </div>
        <div class="panel" data-reveal="2">
          <div class="panel-head"><h2 class="px-label">fastest open · per-relay colour</h2></div>
          <div class="series">
            {#each charts.fastest as f (f.row.url)}
              {@const t = tint(f.row.url)}
              {@const color = relayColors ? relayTintColor(f.row.url, scheme) : 'var(--muted)'}
              <div class="series-row" style:--rc-h={t.h} style:--rc-j={t.j}>
                <i class="swatch" style:background={color}></i>
                <div class="row">
                  <a class="ellipsis rc" href={relayPath(f.row.url)}>{f.row.host}</a>
                  {@render listButtons(f.row.url)}
                </div>
                <span class="bar" style:width={`${f.width}%`} style:background={color}></span>
                <span class="num muted">{fmtN(f.row.rtt.open)} ms</span>
              </div>
            {/each}
          </div>
        </div>
        <div class="panel" data-reveal="2">
          <div class="panel-head"><h2 class="px-label">software share</h2></div>
          <div>
            <div
              class="share"
              role="img"
              aria-label={charts.share.map((p) => `${p.label} ${pct(p.value, charts.shareTotal)}`).join(', ')}
            >
              {#each charts.share as p, i (p.label)}
                <span
                  title={`${p.label} · ${fmtN(p.value)}`}
                  style:width={`${(p.value / (charts.shareTotal || 1)) * 100}%`}
                  style:background={SHARE_COLORS[i % SHARE_COLORS.length]}
                ></span>
              {/each}
            </div>
            <div class="share-legend">
              {#each charts.share as p, i (p.label)}
                <span
                  ><i style:background={SHARE_COLORS[i % SHARE_COLORS.length]}></i>{p.label}
                  {pct(p.value, charts.shareTotal)}</span
                >
              {/each}
            </div>
          </div>
        </div>
        <div class="panel" data-reveal="2">
          <div class="panel-head"><h2 class="px-label">countries</h2></div>
          <div class="hbars">
            {#each charts.cc as b (b.label)}
              <div class="hbar">
                <span class="lbl">{b.label}</span>
                <div class="track"><div class="fill" style:width={`${b.width}%`}></div></div>
                <span class="num muted">{fmtN(b.value)}</span>
              </div>
            {/each}
          </div>
        </div>
        <div class="panel" data-reveal="2">
          <div class="panel-head"><h2 class="px-label">nip support</h2></div>
          <div class="hbars">
            {#each charts.nips as b (b.label)}
              <div class="hbar">
                <span class="lbl">{b.label}</span>
                <div class="track"><div class="fill alt" style:width={`${b.width}%`}></div></div>
                <span class="num muted">{fmtN(b.value)}</span>
              </div>
            {/each}
          </div>
        </div>
      </div>
    </div>
  {:else if st.view === 'map'}
    <!-- mockups js/pages/relays.js › map(vis, { monitors, tint }): the .map panel, here drawn by the real
         monitor-globe napplet, flat (approved amendment) in its relays layer (NAP-CONFIG, napplets/policy.ts › configFor) -->
    <div class="scrollpane pad">
      <div class="map" data-map-panel data-reveal="chart">
        <NappletSlot
          id="relays-map"
          initial="flat"
          label="relays"
          chrome={false}
          look={mapPlaces ? 'reach' : 'panel'}
          places={mapPlaces}
        />
        <div class="legend">
          <span class="state online">online</span>
          <span class="state stale">stale</span>
          <span class="state offline">offline</span>
          <span class="live-text">■ monitor</span>
        </div>
      </div>
      <p class="muted note" data-reveal="2">
        {fmtN(shown.filter((r) => r.geo).length)} relays with a geohash · dots in each relay’s colour · cyan squares
        are nostr.watch monitors
      </p>
    </div>
  {/if}
</div>

<SelectionBar {selected} clear={() => (selected = [])} />
