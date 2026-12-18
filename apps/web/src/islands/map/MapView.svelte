<script lang="ts" module>
  /** What a marker shows: its state class, its own colour (relay tint), where it leads, and its tooltip. */
  export type Mark = {
    cls: string
    color?: string | null
    href: string | null
    title: string
    lines: string[]
    shape: 'dot' | 'square'
  }
</script>

<script lang="ts">
  // The interactive flat map (mockups js/charts.js › map, drawn in the page instead of a napplet so it can zoom,
  // group and take the keyboard): coastlines and graticule in the mockup's `.map` panel, markers grouped by
  // zoom level (model.ts › clusterPoints), a ring on the points that are "seen" (a live report arrived, or an
  // active monitor) with a ping when one arrives, and a tooltip on hover and on keyboard focus.
  // Keyboard: Tab reaches the map (one stop, roving focus), arrows move between markers, Shift+arrows pan,
  // + / − zoom, 0 resets, Enter opens a marker or zooms into a group, Escape hides the tooltip or list.
  import { onMount, tick } from 'svelte'
  import {
    CELL,
    H,
    HOME,
    MAX_K,
    W,
    centreOn,
    clampView,
    clusterPoints,
    coastPaths,
    inView,
    kForLevel,
    levelOf,
    nearestInDirection,
    panBy,
    splitLevel,
    tally,
    viewBox,
    zoomAt,
    type Cluster,
    type Dir,
    type MapPoint,
    type View,
    type XY,
  } from './model.ts'

  let {
    points,
    label,
    nouns,
    order = [],
    clsLabel = {},
    seenLabel,
    testid = 'map',
    byState = false,
  }: {
    points: MapPoint<Mark>[]
    /** the map's accessible name */
    label: string
    /** per kind: [one, many] ('relay', 'relays') */
    nouns: Record<string, [string, string]>
    /** state classes in tally order */
    order?: string[]
    /** a state class's words in tooltips (default: the class) */
    clsLabel?: Record<string, string>
    /** what a ring means ('seen live', 'active') */
    seenLabel: string
    testid?: string
    /** colour square markers by their state instead of the monitor colour (the monitors page) */
    byState?: boolean
  } = $props()

  let view: View = $state(HOME)
  let w = $state(1000)
  let h = $state(500)
  let coast: string[] = $state([])
  let svg: SVGSVGElement | undefined = $state()
  let root: HTMLElement | undefined = $state()
  let focusId: string | null = $state(null)
  /** a member of the focused marker, to find it again after the groups change */
  let focusMember: string | null = null
  let tipId: string | null = $state(null)
  let list: Cluster<Mark> | null = $state(null)
  let listEl: HTMLElement | undefined = $state()
  let fresh: Set<string> = $state(new Set())
  let announce = $state('')

  const uid = `map-${Math.random().toString(36).slice(2, 8)}`
  const level = $derived(levelOf(view.k))
  /** a level-0 cell: about 38 px whatever the panel's width (phones group more), never under 3/4 of CELL */
  const base = $derived(Math.max(CELL * 0.75, (38 * W) / Math.max(1, w)))
  const clusters = $derived(clusterPoints(points, level, base))
  const vb = $derived(viewBox(view))
  /** world units per CSS pixel */
  const u = $derived(W / (Math.max(1, w) * view.k))
  const shown = $derived(clusters.filter((c) => inView(view, c.xy, 24 * u)))
  const byId = $derived(new Map(clusters.map((c) => [c.id, c])))
  const tabbable = $derived((focusId && shown.find((c) => c.id === focusId)?.id) ?? shown[0]?.id ?? null)
  const tip = $derived(tipId ? (byId.get(tipId) ?? null) : null)

  const noun = (kind: string, n: number) => (nouns[kind] ?? [kind, `${kind}s`])[n === 1 ? 0 : 1]
  const words = (cls: string) => clsLabel[cls] ?? cls
  const majority = (c: Cluster<Mark>) => tally(c.members, (d) => d.cls, order)[0]?.[0] ?? ''
  const size = (c: Cluster<Mark>) =>
    c.members.length === 1
      ? c.members[0].data.shape === 'square'
        ? 11
        : 6
      : Math.min(30, 15 + 3 * Math.log2(c.members.length))

  function summary(c: Cluster<Mark>): { title: string; lines: string[]; hint: string } {
    if (c.members.length === 1) {
      const d = c.members[0].data
      return {
        title: d.title,
        lines: [...d.lines, ...(c.seen ? [seenLabel] : [])],
        hint: d.href ? 'click or press enter to open' : '',
      }
    }
    const n = c.members.length
    const parts = tally(c.members, (d) => d.cls, order).map(([k, v]) => `${v} ${words(k)}`)
    return {
      title: `${n} ${noun(c.kind, n)}`,
      lines: [parts.join(' · '), ...(c.seen ? [`${c.seen} ${seenLabel}`] : [])],
      hint: c.splittable ? 'click or press enter to zoom in' : 'click or press enter to list them',
    }
  }
  const ariaLabel = (c: Cluster<Mark>) => {
    const s = summary(c)
    return [s.title, ...s.lines].join(', ')
  }

  /** a world point → CSS px inside the panel */
  const toPx = ([x, y]: XY): XY => [((x - vb[0]) / vb[2]) * w, ((y - vb[1]) / vb[3]) * h]
  /** a pointer event → world units */
  function toWorld(e: { clientX: number; clientY: number }): XY {
    const r = svg!.getBoundingClientRect()
    return [
      vb[0] + ((e.clientX - r.left) / Math.max(1, r.width)) * vb[2],
      vb[1] + ((e.clientY - r.top) / Math.max(1, r.height)) * vb[3],
    ]
  }

  function setView(next: View) {
    const was = levelOf(view.k)
    view = clampView(next)
    if (levelOf(view.k) !== was)
      announce = `zoom ×${Math.round(view.k)}, ${clusterPoints(points, levelOf(view.k), base).length} markers`
  }
  const zoomBy = (f: number, at?: XY) => setView(zoomAt(view, f, at))

  const markEl = (id: string) =>
    [...(svg?.querySelectorAll<SVGElement>('[data-mark]') ?? [])].find(
      (m) => m.getAttribute('data-mark') === id,
    )

  /** focus a marker by one of its members, after the DOM has caught up */
  async function refocus() {
    await tick()
    const c = focusMember ? clusters.find((x) => x.members.some((m) => m.id === focusMember)) : null
    const id = c && shown.some((s) => s.id === c.id) ? c.id : tabbable
    if (!id) return
    focusId = id
    await tick()
    markEl(id)?.focus()
  }

  function act(c: Cluster<Mark>) {
    focusMember = c.members[0].id
    if (c.members.length === 1) return
    if (c.splittable) {
      setView(centreOn(c.xy, Math.max(view.k, kForLevel(Math.min(splitLevel(c, level, base), level + 2)))))
      void refocus()
      return
    }
    list = c
    tipId = null
    void tick().then(() => listEl?.querySelector<HTMLElement>('a, button')?.focus())
  }

  function closeList() {
    const c = list
    list = null
    if (c) {
      focusMember = c.members[0].id
      void refocus()
    }
  }

  const KEY_DIR: Record<string, Dir> = {
    ArrowLeft: 'left',
    ArrowRight: 'right',
    ArrowUp: 'up',
    ArrowDown: 'down',
  }
  const PAN: Record<Dir, [number, number]> = {
    left: [-0.25, 0],
    right: [0.25, 0],
    up: [0, -0.25],
    down: [0, 0.25],
  }

  function onKey(e: KeyboardEvent) {
    const id = (e.target as Element).closest?.('[data-mark]')?.getAttribute('data-mark')
    const c = id ? byId.get(id) : undefined
    const dir = KEY_DIR[e.key]
    if (dir) {
      e.preventDefault()
      const next = !e.shiftKey && c ? nearestInDirection(c.xy, dir, shown, c.id) : null
      if (next) {
        focusMember = next.members[0].id
        focusId = next.id
        void tick().then(() => markEl(next.id)?.focus())
      } else {
        setView(panBy(view, ...PAN[dir]))
        void refocus()
      }
      return
    }
    if (e.key === '+' || e.key === '=') {
      e.preventDefault()
      zoomBy(2, c?.xy)
      void refocus()
    } else if (e.key === '-' || e.key === '_') {
      e.preventDefault()
      zoomBy(0.5, c?.xy)
      void refocus()
    } else if (e.key === '0') {
      e.preventDefault()
      setView(HOME)
      void refocus()
    } else if (e.key === 'Escape') {
      if (tipId) {
        e.preventDefault()
        tipId = null
      }
    } else if (c && c.members.length > 1 && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault()
      act(c)
    } else if (c && e.key === ' ') {
      e.preventDefault()
      ;(e.target as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    }
  }

  // pointer: drag to pan, wheel to zoom about the pointer, double-click to zoom in
  let drag: { x: number; y: number; view: View; moved: boolean } | null = null
  let dragged = false
  let grabbing = $state(false)
  function onDown(e: PointerEvent) {
    if (e.button !== 0 || e.pointerType === 'touch') return
    drag = { x: e.clientX, y: e.clientY, view, moved: false }
  }
  function onMove(e: PointerEvent) {
    if (!drag) return
    const dx = e.clientX - drag.x
    const dy = e.clientY - drag.y
    if (!drag.moved && Math.hypot(dx, dy) < 4) return
    if (!drag.moved) svg?.setPointerCapture?.(e.pointerId)
    drag.moved = true
    grabbing = true
    tipId = null
    const r = svg!.getBoundingClientRect()
    const s = W / drag.view.k / Math.max(1, r.width)
    view = clampView({ ...drag.view, cx: drag.view.cx - dx * s, cy: drag.view.cy - dy * s })
  }
  function onUp(e: PointerEvent) {
    if (!drag) return
    dragged = drag.moved
    if (drag.moved) svg?.releasePointerCapture?.(e.pointerId)
    drag = null
    grabbing = false
  }
  function onClick(e: MouseEvent) {
    if (dragged) {
      e.preventDefault()
      e.stopPropagation()
      dragged = false
      return
    }
    const id = (e.target as Element).closest?.('[data-mark]')?.getAttribute('data-mark')
    const c = id ? byId.get(id) : undefined
    if (c && c.members.length > 1) {
      e.preventDefault()
      act(c)
    }
  }
  function onDbl(e: MouseEvent) {
    if ((e.target as Element).closest?.('[data-mark]')) return
    zoomBy(2, toWorld(e))
  }

  onMount(() => {
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey && Math.abs(e.deltaY) < 1) return
      e.preventDefault()
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY
      zoomBy(Math.exp(-Math.max(-120, Math.min(120, dy)) * 0.004), toWorld(e))
    }
    svg?.addEventListener('wheel', onWheel, { passive: false })
    // the panel's size, for marker sizes in px and the tooltip's place (no ResizeObserver: a fixed guess)
    const measure = () => {
      const r = root?.getBoundingClientRect()
      if (r && r.width > 0) ((w = r.width), (h = r.height || r.width / 2))
    }
    measure()
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    if (root) ro?.observe(root)
    let alive = true
    void import('./world-lines.json').then((m) => {
      if (alive) coast = coastPaths((m.default ?? m) as unknown as [number, number][][])
    })
    return () => {
      alive = false
      svg?.removeEventListener('wheel', onWheel)
      ro?.disconnect()
    }
  })

  // a ping on the points that just became "seen" (not on the first paint, nor when motion is off)
  let known: Set<string> | null = null
  $effect(() => {
    const now = new Set(points.filter((p) => p.seen).map((p) => p.id))
    const before = known
    known = now
    if (!before) return
    const added = [...now].filter((id) => !before.has(id))
    if (!added.length) return
    fresh = new Set([...fresh, ...added])
    setTimeout(() => {
      fresh = new Set([...fresh].filter((id) => !added.includes(id)))
    }, 1600)
  })
  const isFresh = (c: Cluster<Mark>) => c.members.some((m) => fresh.has(m.id))

  /** where the tooltip goes: above the marker, else below, else beside it (a short panel), always inside */
  /** the tooltip's text: on a short panel (phones) just the title, the first line and the ring's meaning */
  const tipText = $derived.by(() => {
    if (!tip) return null
    const s = summary(tip)
    if (h >= 260) return s
    const seen = s.lines.filter((l) => l === seenLabel || l.endsWith(` ${seenLabel}`))
    return { title: s.title, lines: [...new Set([s.lines[0], ...seen])], hint: '' }
  })
  const tipPos = $derived.by(() => {
    if (!tip || !tipText) return null
    const [x, y] = toPx(tip.xy)
    const s = tipText
    const th = 24 + 17 * (1 + s.lines.length + (s.hint ? 1 : 0))
    const tw = 270
    const left = Math.max(tw / 2 + 4, Math.min(w - tw / 2 - 4, x))
    if (y - 14 - th >= 4) return { left, top: y - 14, place: 'above' }
    if (y + 18 + th <= h - 4) return { left, top: y + 18, place: 'below' }
    // a short panel: beside the marker on the roomier side, kept inside
    const right = x < w / 2
    return {
      left: right ? x + 14 : x - 14,
      top: Math.max(4, Math.min(h - th - 4, y - th / 2)),
      place: right ? 'right' : 'left',
    }
  })
</script>

<div
  class="map-ix"
  class:by-state={byState}
  bind:this={root}
  data-testid={testid}
  data-level={level}
  data-zoom={view.k.toFixed(2)}
  data-markers={shown.length}
>
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <svg
    bind:this={svg}
    viewBox={vb.map((v) => v.toFixed(3)).join(' ')}
    preserveAspectRatio="xMidYMid meet"
    role="group"
    aria-label={`${label}. Arrow keys move between markers, shift and arrows pan, plus and minus zoom, 0 resets.`}
    class:grabbing
    onkeydown={onKey}
    onpointerdown={onDown}
    onpointermove={onMove}
    onpointerup={onUp}
    onpointercancel={onUp}
    onclick={onClick}
    ondblclick={onDbl}
  >
    <g aria-hidden="true">
      {#each [-150, -120, -90, -60, -30, 0, 30, 60, 90, 120, 150] as lon (lon)}
        <line class="grat" x1={lon + 180} x2={lon + 180} y1="0" y2={H} />
      {/each}
      {#each [-60, -30, 0, 30, 60] as lat (lat)}
        <line class="grat" x1="0" x2={W} y1={90 - lat} y2={90 - lat} />
      {/each}
      {#each coast as d, i (i)}
        <path class="coast" {d} />
      {/each}
    </g>
    <g data-cells="">
      {#each shown as c (c.id)}
        {@const s = size(c) * u}
        {@const one = c.members.length === 1 ? c.members[0].data : null}
        {@const tabindex = c.id === tabbable ? 0 : -1}
        {#if one}
          <a
            href={one.href ?? undefined}
            data-mark={c.id}
            {tabindex}
            role={one.href ? undefined : 'img'}
            aria-label={ariaLabel(c)}
            aria-describedby={tipId === c.id ? `${uid}-tip` : undefined}
            class={['mk', one.shape, one.cls, c.seen && 'seen', isFresh(c) && 'fresh']}
            onpointerenter={() => (tipId = c.id)}
            onpointerleave={() => tipId === c.id && (tipId = null)}
            onfocus={() => ((tipId = c.id), (focusId = c.id), (focusMember = c.members[0].id))}
            onblur={() => tipId === c.id && (tipId = null)}
          >
            {#if c.seen}
              <rect class="ring" x={c.xy[0] - s} y={c.xy[1] - s} width={s * 2} height={s * 2} />
            {/if}
            <rect
              class={['pt', one.shape === 'square' ? 'mon' : one.cls, one.color && 'tinted']}
              x={c.xy[0] - s / 2}
              y={c.xy[1] - s / 2}
              width={s}
              height={s}
              style:fill={one.color ?? undefined}
            />
            <rect class="hit" x={c.xy[0] - 6 * u} y={c.xy[1] - 6 * u} width={12 * u} height={12 * u} />
          </a>
        {:else}
          <g
            data-mark={c.id}
            {tabindex}
            role="button"
            aria-label={ariaLabel(c)}
            aria-describedby={tipId === c.id ? `${uid}-tip` : undefined}
            class={['mk', 'grp', c.kind, majority(c), c.seen && 'seen', isFresh(c) && 'fresh']}
            onpointerenter={() => (tipId = c.id)}
            onpointerleave={() => tipId === c.id && (tipId = null)}
            onfocus={() => ((tipId = c.id), (focusId = c.id), (focusMember = c.members[0].id))}
            onblur={() => tipId === c.id && (tipId = null)}
          >
            {#if c.seen}
              <rect
                class="ring"
                x={c.xy[0] - s / 2 - 3 * u}
                y={c.xy[1] - s / 2 - 3 * u}
                width={s + 6 * u}
                height={s + 6 * u}
              />
            {/if}
            <rect class="box" x={c.xy[0] - s / 2} y={c.xy[1] - s / 2} width={s} height={s} />
            <text x={c.xy[0]} y={c.xy[1]} font-size={10.5 * u} dy="0.35em" text-anchor="middle"
              >{c.members.length}</text
            >
          </g>
        {/if}
      {/each}
    </g>
  </svg>

  <div class="map-ctl" role="group" aria-label="zoom">
    <button
      type="button"
      class="btn xs"
      aria-label="zoom in"
      title="zoom in (+)"
      disabled={view.k >= MAX_K}
      onclick={() => zoomBy(2)}>+</button
    >
    <button
      type="button"
      class="btn xs"
      aria-label="zoom out"
      title="zoom out (−)"
      disabled={view.k <= 1}
      onclick={() => zoomBy(0.5)}>−</button
    >
    <button
      type="button"
      class="btn xs"
      aria-label="reset the view"
      title="reset (0)"
      disabled={view.k <= 1}
      onclick={() => setView(HOME)}>⟲</button
    >
    <span class="zoom num muted" aria-hidden="true"
      >×{view.k < 10 ? view.k.toFixed(1) : Math.round(view.k)}</span
    >
  </div>

  {#if tip && tipPos && tipText && !list}
    {@const s = tipText}
    <div
      class={['map-tip', tipPos.place]}
      id={`${uid}-tip`}
      role="tooltip"
      style:left={`${tipPos.left}px`}
      style:top={`${tipPos.top}px`}
    >
      <strong>{s.title}</strong>
      {#each s.lines as line, i (i)}
        <span class={line === seenLabel || line.endsWith(` ${seenLabel}`) ? 'live-text' : 'muted'}
          >{line}</span
        >
      {/each}
      {#if s.hint}<span class="hint muted">{s.hint}</span>{/if}
    </div>
  {/if}

  {#if list}
    <div
      class="map-list"
      role="dialog"
      aria-label={`${list.members.length} ${noun(list.kind, list.members.length)} at this place`}
      tabindex="-1"
      bind:this={listEl}
      onkeydown={(e) => e.key === 'Escape' && (e.preventDefault(), closeList())}
    >
      <div class="map-list-head">
        <span class="px-label"
          >{list.members.length} {noun(list.kind, list.members.length)} at this place</span
        >
        <button type="button" class="btn ghost xs" aria-label="close the list" onclick={closeList}>×</button>
      </div>
      <ul>
        {#each list.members.slice(0, 60) as m (m.id)}
          <li>
            <span class={['state', m.data.cls]}></span>
            {#if m.data.href}<a href={m.data.href}>{m.data.title}</a>{:else}<span>{m.data.title}</span>{/if}
            {#if m.seen}<span class="live-text">· {seenLabel}</span>{/if}
          </li>
        {/each}
      </ul>
      {#if list.members.length > 60}<p class="muted">
          and {list.members.length - 60} more: zoom the table to them with a filter
        </p>{/if}
    </div>
  {/if}
  <p class="sr-only" aria-live="polite">{announce}</p>
</div>

<style>
  .map-ix {
    position: absolute;
    inset: 0;
  }
  .map-ix svg {
    display: block;
    width: 100%;
    height: 100%;
    cursor: grab;
    touch-action: pan-x pan-y;
    user-select: none;
  }
  .map-ix svg.grabbing {
    cursor: grabbing;
  }
  .map-ix :global(.mk) {
    cursor: pointer;
    outline: none;
  }
  .map-ix :global(.mk .hit) {
    fill: transparent;
  }
  .map-ix :global(.mk.square .pt.mon) {
    fill: var(--live);
  }
  .map-ix :global(.mk .ring) {
    fill: none;
    stroke: var(--live);
    stroke-width: 1;
    vector-effect: non-scaling-stroke;
    transform-box: fill-box;
    transform-origin: center;
  }
  .map-ix :global(.grp .box) {
    fill: color-mix(in srgb, var(--primary) 14%, var(--surface));
    stroke: color-mix(in srgb, var(--primary) 60%, transparent);
    stroke-width: 1;
    vector-effect: non-scaling-stroke;
  }
  .map-ix :global(.grp.stale .box) {
    stroke: var(--state-stale);
  }
  .map-ix :global(.grp.offline .box) {
    stroke: var(--state-offline);
  }
  .map-ix :global(.grp.dead .box) {
    stroke: var(--state-dead);
  }
  .map-ix :global(.grp.monitor .box) {
    stroke: var(--live);
    fill: color-mix(in srgb, var(--live) 12%, var(--surface));
  }
  .map-ix :global(.grp text) {
    fill: var(--fg);
    font-family: var(--font-data);
    font-variant-numeric: tabular-nums;
    pointer-events: none;
  }
  .map-ix :global(.mk.offline .pt:not(.tinted):not(.mon)) {
    fill: var(--state-offline);
  }
  .map-ix :global(.mk.stale .pt:not(.tinted):not(.mon)) {
    fill: var(--state-stale);
  }
  .map-ix :global(.mk.dead .pt:not(.tinted):not(.mon)) {
    fill: var(--state-dead);
  }
  .map-ix :global(.mk.square.dead .pt.mon),
  .map-ix :global(.mk.square.offline .pt.mon) {
    fill: none;
    stroke: var(--live);
    stroke-width: 1;
    vector-effect: non-scaling-stroke;
  }
  .map-ix :global(.mk.square.stale .pt.mon) {
    opacity: 0.6;
  }
  .map-ix.by-state :global(.mk.square .pt.mon) {
    fill: var(--state-online);
    opacity: 1;
  }
  .map-ix.by-state :global(.mk.square.stale .pt.mon) {
    fill: var(--state-stale);
  }
  .map-ix.by-state :global(.mk.square.offline .pt.mon) {
    fill: var(--state-offline);
    stroke: none;
  }
  .map-ix.by-state :global(.mk.square.dead .pt.mon) {
    fill: none;
    stroke: var(--state-dead);
  }
  .map-ix.by-state :global(.grp.monitor .box) {
    stroke: var(--state-online);
    fill: color-mix(in srgb, var(--state-online) 10%, var(--surface));
  }
  .map-ix.by-state :global(.grp.monitor.stale .box) {
    stroke: var(--state-stale);
  }
  .map-ix.by-state :global(.grp.monitor.offline .box) {
    stroke: var(--state-offline);
  }
  .map-ix.by-state :global(.grp.monitor.dead .box) {
    stroke: var(--state-dead);
    fill: var(--surface);
  }
  .map-ix :global(.mk:focus-visible .box),
  .map-ix :global(.mk:focus-visible .pt),
  .map-ix :global(.mk:hover .box),
  .map-ix :global(.mk:hover .pt) {
    stroke: var(--focus, var(--primary));
    stroke-width: 2;
    vector-effect: non-scaling-stroke;
  }
  :global(:root[data-motion='full']) .map-ix :global(.mk.fresh .ring) {
    animation: map-ping 1.4s ease-out 1;
  }
  @keyframes map-ping {
    0% {
      transform: scale(3);
      opacity: 0;
    }
    35% {
      opacity: 1;
    }
    100% {
      transform: scale(1);
      opacity: 1;
    }
  }
  .map-ctl {
    position: absolute;
    right: 10px;
    top: 10px;
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .map-ctl .btn {
    min-width: 26px;
    justify-content: center;
    background: var(--surface);
  }
  .map-ctl .zoom {
    font-size: 11px;
    min-width: 3.5ch;
    text-align: right;
  }
  .map-tip {
    position: absolute;
    transform: translate(-50%, -100%);
    display: grid;
    gap: 2px;
    max-width: min(260px, calc(50% - 20px));
    padding: 6px 9px;
    background: var(--surface-2, var(--surface));
    border: 1px solid var(--border);
    border-radius: var(--radius);
    font-size: 12px;
    line-height: 1.35;
    pointer-events: none;
    z-index: 2;
    box-shadow: 0 4px 14px color-mix(in srgb, black 30%, transparent);
  }
  .map-tip.below {
    transform: translate(-50%, 0);
  }
  .map-tip.right {
    transform: none;
  }
  .map-tip.left {
    transform: translate(-100%, 0);
  }
  .map-tip strong {
    font-family: var(--font-data);
    font-weight: 500;
    overflow-wrap: anywhere;
  }
  .map-tip span {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .map-tip .hint {
    font-size: 11px;
  }
  .map-list {
    position: absolute;
    right: 10px;
    top: 44px;
    bottom: 10px;
    width: min(320px, calc(100% - 20px));
    overflow: auto;
    padding: 8px 10px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    z-index: 3;
    font-size: 12.5px;
  }
  .map-list-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 6px;
  }
  .map-list ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 3px;
  }
  .map-list li {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .map-list li a {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-data);
  }
</style>
