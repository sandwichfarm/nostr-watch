<script lang="ts">
  import { onMount, tick, untrack } from 'svelte'
  import LiveAccount, { type Viewer } from './LiveAccount.svelte'
  import { WatchAudio } from './audio.ts'
  import { createEarth } from './earth.ts'
  import { selectedAuthors, watchLive } from './live.ts'
  import type { FeedStatus, WatchSeed } from './model.ts'
  import { Programme, type Showing } from './programme.ts'
  import { watchProfiles } from './profiles.ts'
  import { ScenePacing } from './pacing.ts'
  import { GroupRotation, groupDuration } from './rotation.ts'
  import {
    readWatchPreferences,
    saveWatchPreferences,
    traceRun,
    type WatchPreferences,
  } from './preferences.ts'
  import PreferencesDrawer from './PreferencesDrawer.svelte'
  import Reactions from './Reactions.svelte'
  import { profileRelays } from '../napplets/common.ts'
  import { marker, present, scenes, type Panel } from './presentation.ts'
  import { kinds, type Kind, type Scene } from './scene.ts'
  import { shootingStars } from './stars.ts'
  import Details from './Details.svelte'
  import Icon from './Icon.svelte'
  import ZapDialog, { type Recipient } from './ZapDialog.svelte'

  let { host, seed }: { host: HTMLElement; seed: WatchSeed } = $props()
  let viewer = $state.raw<Viewer>()
  let root: HTMLElement
  let world: HTMLCanvasElement
  let chapters: HTMLElement
  let layer: HTMLElement
  let earth: ReturnType<typeof createEarth>
  let stars: ReturnType<typeof shootingStars>
  let programme = $state.raw(untrack(() => new Programme(seed, selectedAuthors(host))))
  const lookup = untrack(() => watchProfiles(host, seed))
  const relays = untrack(() => profileRelays(host.dataset.profileRelays))
  // An invoice belongs to the identity that was clicked, independent of subsequent scene changes.
  let recipient = $state.raw<Recipient | null>(null)
  const audio = new WatchAudio()
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const statusNames = { connecting: 'Connecting', live: 'Live', offline: 'Offline', disabled: 'Snapshot' }
  const clock = () => Math.floor(Date.now() / 1000)
  let now = $state(clock())
  let time = $derived(new Date(now * 1000).toISOString().slice(11, 19))
  let settings = $state.raw(readWatchPreferences())
  let drawer = $state(false)
  let saved = $state(true)
  let feedSettings = untrack(() => settings)
  let stopFeed = () => {}
  let status = $state<FeedStatus>('connecting')
  let panel = $state.raw<Panel | null>(null)
  let groups = $state.raw<string[]>([])
  let cursor = $state(0)
  let kind = $derived<Scene>(panel?.kind ?? 'overview')
  let chosen = $derived(panel?.rows[cursor] ?? null)
  let accent = $derived(panel?.monitor?.tone ?? scenes[kind].color)
  let counts = $state.raw(kinds.map(() => 0))
  let playing = $state(!reduced.matches)
  let flat = $state(untrack(() => settings.projection === 'map'))
  let trace = $state<'projectile' | 'fibre'>(
    untrack(() => (settings.traces === 'fibre' ? 'fibre' : 'projectile')),
  )
  let scenesLeft = untrack(() => traceRun(settings))
  let traceLabel = $derived(trace === 'fibre' ? 'Fibre' : 'Projectile')
  let otherTrace = $derived(trace === 'fibre' ? 'Projectile' : 'Fibre')
  let sound = $state(false)
  let pending = false
  let elapsed = 0
  let duration = Infinity
  let rotation: GroupRotation | undefined
  let settle = 0
  let pacing = untrack(() => new ScenePacing(settings))
  let away = 0
  let resumeAfter: Kind | undefined
  let lastFrame = 0
  let disposed = false

  // Wait for Svelte to lay out the new panel before computing the projection
  // and its labels. The canvas and orbit clocks survive every scene cut.
  async function frame(reset = true, satellite?: number) {
    await tick()
    if (disposed) return
    const focus = root.querySelector<HTMLElement>('#focus')!
    if (reset) focus.scrollTop = 0
    const active = focus.querySelector<HTMLElement>('.line[aria-pressed=true]')
    if (active && focus.scrollHeight > focus.clientHeight) {
      const offset = active.getBoundingClientRect().top - focus.getBoundingClientRect().top
      if (offset < 0 || offset + active.offsetHeight > focus.clientHeight)
        focus.scrollTop += offset < 0 ? offset : offset + active.offsetHeight - focus.clientHeight + 3
    }
    const start = Math.floor(cursor / 5) * 5
    earth.frame(
      {
        kind,
        rows: panel?.rows.slice(start, start + 5) ?? [],
        chosen,
        monitor: panel?.monitor ?? null,
        accent,
        flat,
        versionPoints: panel?.versionPoints ?? [],
      },
      reset,
    )
    if (satellite !== undefined) earth.prefer(satellite)
  }

  function projection(next: boolean) {
    if (flat === next) return
    if (!reduced.matches)
      world.animate(
        [
          { opacity: 0.18, transform: 'scale(.965)' },
          { opacity: 1, transform: 'scale(1)' },
        ],
        { duration: 480, easing: 'ease-out' },
      )
    flat = next
  }
  function view(next: boolean) {
    if (next === flat) return
    if (settings.projection !== 'auto') configure({ ...settings, projection: next ? 'map' : 'globe' })
    else {
      projection(next)
      void frame()
    }
    audio.cue(flat ? 'map' : 'globe')
  }
  function switchTraces() {
    trace = trace === 'projectile' ? 'fibre' : 'projectile'
    earth.setAnimation(trace)
    scenesLeft = traceRun(settings)
  }
  function toggleTraces() {
    if (settings.traces === 'auto') switchTraces()
    else configure({ ...settings, traces: trace === 'fibre' ? 'projectile' : 'fibre' })
    audio.cue('select')
  }

  function configure(next: WatchPreferences, resetZoom = false) {
    const previous = settings
    settings = next
    saved = saveWatchPreferences(next)
    if (panel && (panel.kind === 'checks' || panel.kind === 'sweep')) {
      // Scene length changes the number of turns. Speed alone changes the time on a relay.
      const progress = rotation?.progress(elapsed)
      rotation?.resize(next.sceneMultiplier / previous.sceneMultiplier)
      const adjusted = groupDuration(panel.rows.length, next)
      elapsed *= adjusted / duration
      duration = adjusted
      planTurns(progress)
    } else if (panel && next.sceneMultiplier !== previous.sceneMultiplier) {
      const ratio = next.sceneMultiplier / previous.sceneMultiplier
      elapsed *= ratio
      duration *= ratio
    }
    pacing.configure(next)
    earth.configure(next)
    if (resetZoom) earth.resetZoom()
    audio.configure(next)
    stars.configure(next)
    if (next.traces !== 'auto' && trace !== next.traces) switchTraces()
    else if (
      next.traceMin !== previous.traceMin ||
      next.traceMax !== previous.traceMax ||
      next.traces !== previous.traces
    )
      scenesLeft = traceRun(next)
    if (next.projection !== previous.projection) {
      projection(next.projection === 'auto' ? scenes[kind].flat : next.projection === 'map')
      void frame()
    }
  }

  function closeDrawer() {
    drawer = false
    // Reconnect only once, after a whole drag or series of changes.
    if (
      feedSettings.lookbackMinutes !== settings.lookbackMinutes ||
      feedSettings.responseSeconds !== settings.responseSeconds ||
      feedSettings.retrySeconds !== settings.retrySeconds
    ) {
      stopFeed()
      resetProgramme(selectedAuthors(host))
      connect()
    }
  }

  function badges() {
    counts = kinds.map((k) => programme.director.count(k))
    pending = false
  }
  function planTurns(progress?: number) {
    if (!rotation) return
    groups = rotation.plan(programme.director.groups(rotation.kind), duration, elapsed, settings, progress)
  }
  function showGroup(showing: Showing) {
    panel = present(seed, showing, settings.batchSize)
    cursor = 0
    elapsed = 0
    if (rotation) {
      rotation.shown.add(showing.key)
      duration = groupDuration(panel.rows.length, settings)
      planTurns()
    } else {
      const grouped = showing.kind === 'checks' || showing.kind === 'sweep'
      duration = grouped
        ? groupDuration(panel.rows.length, settings)
        : pacing.seconds(showing.kind, panel.rows.length, programme.director.count(showing.kind))
      groups = grouped ? programme.groups(showing.kind) : []
    }
  }
  function start(showing: Showing | null, satellite?: number) {
    const next = showing?.kind ?? 'overview'
    // Paging between groups keeps the scene open. Only leaving it resets its inbox.
    if (panel && panel.kind !== next) programme.director.flush(panel.kind)
    if (!showing) {
      resumeAfter = panel?.kind
      away = 0
    }
    // Keep the same trace style through paging, projection changes and idle periods.
    if (showing && next !== kind && settings.traces === 'auto') {
      if (scenesLeft === 0) switchTraces()
      scenesLeft--
    }
    if (satellite === undefined && kind !== next && settings.projection === 'auto')
      projection(scenes[next].flat)
    rotation = undefined
    settle = 0
    if (showing) {
      if (!showing.replay && (next === 'checks' || next === 'sweep')) {
        const budget = pacing.seconds(next, settings.batchSize, programme.director.count(next))
        rotation = new GroupRotation(next, budget)
      }
      showGroup(showing)
    } else {
      panel = null
      cursor = elapsed = 0
      duration = Infinity
      groups = []
    }
    badges()
    void frame(true, satellite)
    audio.cue(next)
  }
  function go(next: Kind, key?: string) {
    if (next === 'checks' || next === 'sweep') key ??= programme.director.groups(next)[0]?.key
    start(programme.show(next, key, settings.batchSize))
  }
  function skip(by: number) {
    const index = kind === 'overview' ? (by > 0 ? -1 : 0) : kinds.indexOf(kind)
    go(kinds[(index + by + kinds.length) % kinds.length]!)
  }
  function move(by: number) {
    if (!panel || groups.length < 2) return
    const index = (groups.indexOf(panel.key) + by + groups.length) % groups.length
    const key = groups[index]
    if (rotation) {
      // Explicit paging can revisit a completed group without restarting the scene.
      const current = groups
      showGroup(programme.show(rotation.kind, key, settings.batchSize))
      groups = current
      badges()
      void frame()
      audio.cue('select')
    } else go(panel.kind, key)
  }
  function pause(paused: boolean) {
    lastFrame = 0
    playing = !paused
    stars.pause(paused)
  }
  function overview() {
    pause(true)
    start(null)
  }
  function select(index: number, manual = true, satellite?: number) {
    if (!panel?.rows[index]) return
    cursor = index
    if (manual) {
      pause(true)
      elapsed = (duration * index) / panel.rows.length
      audio.cue('select')
    } else audio.pulseMs(panel.rows[index].ms)
    void frame(false, satellite)
  }
  function orbit(index: number) {
    const local = panel?.rows.findIndex((row) => !row.geo) ?? -1
    if (local >= 0) return select(local, true, index)
    const showing = programme.satellite(index)
    if (!showing) return
    pause(true)
    start(showing, index)
  }

  function resetEarth() {
    earth?.destroy()
    earth = createEarth({
      root,
      points: programme.points,
      monitors: programme.stations.map(marker),
      onSelect: (row) => select(panel?.rows.findIndex((item) => item === row) ?? -1),
      onSatellite: orbit,
    })
    earth.configure(settings)
    earth.setAnimation(trace)
  }
  function advance(dt: number) {
    elapsed += dt
    if (panel) away += dt
    if (!panel) {
      // Keep Overview readable, and allow late arrivals to form a batch.
      const next = programme.director.next(resumeAfter)
      if (next && (settle += dt) >= settings.settleSeconds && elapsed >= settings.overviewMinimum) go(next)
    } else if (elapsed >= duration) {
      const group = rotation?.finish(duration)
      if (rotation && group !== undefined) {
        showGroup(programme.show(rotation.kind, group, settings.batchSize))
        badges()
        void frame()
        audio.pulseMs(panel.rows[0]?.ms ?? null)
        return
      }
      const next = programme.director.next(panel.kind)
      // Take the break at a scene boundary so a rare announcement finishes.
      if (next && next !== panel.kind && (!settings.overviewInterval || away < settings.overviewInterval))
        go(next)
      else start(null)
    } else {
      const to = Math.floor((elapsed / duration) * panel.rows.length)
      if (to !== cursor) select(to, false)
    }
  }

  async function toggleSound() {
    if (sound) {
      audio.disable()
      sound = false
    } else {
      sound = await audio.enable()
      if (sound) audio.cue(kind)
    }
  }
  function fullscreen() {
    const request = document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen?.()
    request?.catch(() => {})
  }
  function keydown(event: KeyboardEvent) {
    if (
      recipient ||
      drawer ||
      event.defaultPrevented ||
      (event.target instanceof Element && event.target.closest('dialog'))
    )
      return
    if (event.ctrlKey || event.metaKey || event.altKey || event.target instanceof HTMLInputElement) return
    if (event.key === ' ' && event.target instanceof HTMLButtonElement) return
    const actions: Record<string, () => void> = {
      ArrowLeft: () => skip(-1),
      ArrowRight: () => skip(1),
      ' ': () => pause(playing),
      m: toggleSound,
      p: () => (drawer = true),
      g: () => view(!flat),
      t: toggleTraces,
      r: () => frame(),
      f: fullscreen,
      '+': () => earth.zoom(settings.zoomStep),
      '=': () => earth.zoom(settings.zoomStep),
      '-': () => earth.zoom(-settings.zoomStep),
      '0': overview,
    }
    const key = event.key.toLowerCase()
    const action = actions[key]
    if (Object.hasOwn(actions, key)) {
      event.preventDefault()
      action()
    } else if (/^[1-5]$/.test(key)) go(kinds[Number(key) - 1]!)
  }
  function resetProgramme(authors: string[]) {
    // Never replay reports from a disabled monitor or a previous catch-up window.
    stars.clear()
    programme = new Programme(seed, authors)
    pacing = new ScenePacing(settings)
    resetEarth()
    start(null)
  }

  function connect() {
    feedSettings = settings
    stopFeed = watchLive(
      host,
      seed,
      (event) => {
        const before = programme.director.count('init')
        programme.enqueue(event)
        pacing.record()
        pending = true
        if (event.kind === 'init' && !reduced.matches && programme.director.count('init') > before)
          stars.push(event.relay.url)
      },
      (s) => (status = s),
      resetProgramme,
      feedSettings.lookbackMinutes,
      feedSettings.retrySeconds,
      feedSettings.responseSeconds,
    )
  }

  onMount(() => {
    stars = shootingStars(layer)
    stars.configure(settings)
    audio.configure(settings)
    resetEarth()
    void frame()
    const resetClock = () => (lastFrame = 0)
    document.addEventListener('visibilitychange', resetClock)
    let animation = 0
    function draw(now: number) {
      animation = requestAnimationFrame(draw)
      if (document.hidden) return
      const timed = playing && trace === 'fibre' && (kind === 'checks' || kind === 'sweep')
      if (!timed && lastFrame && now - lastFrame < 31) return
      const elapsedMs = lastFrame ? now - lastFrame : 0
      lastFrame = now
      const dt = Math.min(0.1, elapsedMs / 1000)
      if (pending) {
        badges()
        if (rotation) planTurns()
        else if (panel && (kind === 'checks' || kind === 'sweep')) groups = programme.groups(panel.kind)
      }
      if (playing) {
        advance(elapsedMs / 1000)
        stars.draw(dt)
      }
      chapters.style.setProperty('--progress', String(rotation?.progress(elapsed) ?? elapsed / duration))
      earth.draw(dt, playing, elapsedMs)
    }
    connect()
    animation = requestAnimationFrame(draw)
    const timer = setInterval(() => (now = clock()), 1000)
    const reduce = () => {
      if (reduced.matches) {
        pause(true)
        stars.clear()
      }
    }
    reduced.addEventListener('change', reduce)
    return () => {
      disposed = true
      cancelAnimationFrame(animation)
      document.removeEventListener('visibilitychange', resetClock)
      clearInterval(timer)
      reduced.removeEventListener('change', reduce)
      stopFeed()
      stars.clear()
      earth.destroy()
      audio.destroy()
    }
  })
</script>

<svelte:window onkeydown={keydown} />
<div
  id="watch"
  bind:this={root}
  data-scene={kind}
  data-orbit={!!chosen && !chosen.geo}
  data-view={flat ? 'map' : 'globe'}
  data-animation={trace}
  style:--accent={accent}
>
  <header>
    <a class="brand" href="/" data-astro-reload
      ><img src="/brand/mark-dark.svg" width="14" height="14" alt="" /><img
        width="115"
        height="14"
        src="/brand/wordmark-dark.svg"
        alt="nostr.watch"
      /></a
    >
    <a class="tv" href="/" data-astro-reload title="Exit Watch mode" aria-label="Exit Watch mode"
      ><Icon name="tv" /></a
    >
    <div class="right">
      <span id="feed" data-status={status} title="NIP-66 feed from selected monitors"
        ><b></b>{statusNames[status]}</span
      >
      <time id="clock">{time} <span>UTC</span></time><span class="divider"></span>
      <button
        id="traces"
        aria-label={traceLabel + ' traces, switch to ' + otherTrace}
        aria-keyshortcuts="T"
        title={'Switch to ' +
          otherTrace +
          ' (T)' +
          (settings.traces === 'auto'
            ? ` · Traces alternate every ${settings.traceMin}–${settings.traceMax} scenes`
            : '')}
        onclick={toggleTraces}
      >
        <Icon name={trace} /><span>{traceLabel}</span>
      </button>
      <div class="audio">
        <button id="sound" aria-label="Sound" aria-pressed={sound} title="Sound (M)" onclick={toggleSound}>
          <Icon name={sound ? 'sound' : 'mute'} /><span>Sound {sound ? 'on' : 'off'}</span>
        </button>
        <input
          id="volume"
          type="range"
          min="0"
          max="100"
          value={settings.volume}
          oninput={(e) => configure({ ...settings, volume: e.currentTarget.valueAsNumber })}
          aria-label="Volume"
        />
      </div>
      <LiveAccount change={(next) => (viewer = next)} />
      <button
        id="preferences"
        aria-label="Live preferences"
        title="Live preferences (P)"
        aria-keyshortcuts="P"
        aria-haspopup="dialog"
        aria-expanded={drawer}
        onclick={() => (drawer = true)}><Icon name="settings" /></button
      >
      {#if document.fullscreenEnabled}<button
          id="full"
          aria-label="Fullscreen"
          title="Fullscreen (F)"
          onclick={fullscreen}><Icon name="full" /></button
        >{/if}
    </div>
  </header>
  <main id="stage">
    <canvas id="sky" aria-hidden="true"></canvas>
    <canvas
      id="world"
      bind:this={world}
      aria-label="Drag to rotate, use the plus and minus controls to zoom, or choose a relay below."
    ></canvas>
    <div id="stars" bind:this={layer} aria-hidden="true"></div>
    <div class="frame" aria-hidden="true">
      {#each [0, 1, 2, 3] as _}<div class="cross"></div>{/each}
    </div>
    <Details
      overview={programme.overview}
      {panel}
      {cursor}
      {now}
      {groups}
      {status}
      {select}
      {move}
      {lookup}
      zap={(target) => (recipient = target)}
    />
    <div class="legend">
      <span><em></em>Relay</span><span><em></em>Monitor</span><span><em></em>{scenes[kind].label}</span>
    </div>
    <div class="zoom">
      <button id="plus" aria-label="Zoom in" title="Zoom in (+)" onclick={() => earth.zoom(settings.zoomStep)}
        ><Icon name="plus" /></button
      >
      <button id="home" aria-label="Recenter" title="Recenter (R)" onclick={() => frame()}
        ><Icon name="target" /></button
      >
      <button
        id="minus"
        aria-label="Zoom out"
        title="Zoom out (−)"
        onclick={() => earth.zoom(-settings.zoomStep)}><Icon name="minus" /></button
      >
    </div>
    <div class="coords"><span id="position"></span><span id="ratio"></span></div>
  </main>
  <footer>
    <div class="transport">
      <button id="previous" title="Previous scene (←)" aria-label="Previous scene" onclick={() => skip(-1)}
        ><Icon name="prev" /></button
      >
      <button
        id="play"
        aria-label={playing ? 'Pause' : 'Play'}
        title={playing ? 'Pause (space)' : 'Play (space)'}
        onclick={() => pause(playing)}><Icon name={playing ? 'pause' : 'play'} /></button
      >
      <button id="next" title="Next scene (→)" aria-label="Next scene" onclick={() => skip(1)}
        ><Icon name="next" /></button
      >
      <button
        id="overview"
        title="Pause on Network Overview (0)"
        aria-label="Network Overview"
        aria-pressed={kind === 'overview'}
        aria-keyshortcuts="0"
        onclick={overview}
      >
        <Icon name="overview" /><span>Overview</span>
      </button>
    </div>
    <nav id="chapters" aria-label="Scenes" bind:this={chapters}>
      {#each kinds as k, i}
        {@const scene = scenes[k]}
        {@const count = counts[i]!}
        {@const note = count
          ? count + ' new ' + scene.unit + (count === 1 ? '' : 's')
          : k === kind
            ? 'Now showing'
            : 'No new data'}
        <button
          data-idx={i}
          data-count={count}
          data-state={k === kind ? 'current' : count ? 'pending' : 'empty'}
          aria-pressed={k === kind}
          aria-label={scene.name}
          aria-describedby={'note-' + k}
          title={scene.name + ' · ' + note + ' (' + (i + 1) + ')'}
          onclick={() => go(k)}
        >
          <span id={'note-' + k} hidden>{note}</span><Icon name={k} /><span>{scene.name}</span><b
            class="badge"
            aria-hidden="true">{count ? count.toLocaleString('en-US') : ''}</b
          >
        </button>
      {/each}
    </nav>
    <div class="view-actions">
      <div class="views">
        <button
          id="globe"
          aria-pressed={!flat}
          aria-label="Globe"
          title="Globe (G)"
          onclick={() => view(false)}><Icon name="globe" /><span>Globe</span></button
        >
        <button id="map" aria-pressed={flat} aria-label="Map" title="Map (G)" onclick={() => view(true)}
          ><Icon name="map" /><span>Map</span></button
        >
      </div>
      {#if viewer}
        {#key viewer}
          <Reactions {host} {viewer} visible={settings.showReactions} custom={settings.customEmoji} />
        {/key}
      {/if}
    </div>
  </footer>
</div>
{#if drawer}
  <PreferencesDrawer {settings} {configure} {sound} {toggleSound} {saved} dismiss={closeDrawer} />
{/if}
{#if recipient}
  <ZapDialog
    initialAmount={settings.zapAmount}
    {recipient}
    {relays}
    dismiss={() => {
      recipient = null
      // Autoplay may have removed the button that originally had focus.
      if (document.activeElement === document.body)
        chapters.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus()
    }}
  />
{/if}
