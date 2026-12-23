<script lang="ts">
  import { onMount, tick, untrack } from 'svelte'
  import { WatchAudio } from './audio.ts'
  import { createEarth } from './earth.ts'
  import { selectedAuthors, watchLive } from './live.ts'
  import type { FeedStatus, WatchSeed } from './model.ts'
  import { Programme, type Showing } from './programme.ts'
  import { marker, present, scenes, type Panel } from './presentation.ts'
  import { kinds, type Kind, type Scene } from './scene.ts'
  import { shootingStars } from './stars.ts'
  import Details from './Details.svelte'
  import Icon from './Icon.svelte'

  let { host, seed }: { host: HTMLElement; seed: WatchSeed } = $props()
  let root: HTMLElement
  let world: HTMLCanvasElement
  let chapters: HTMLElement
  let layer: HTMLElement
  let earth: ReturnType<typeof createEarth>
  let stars: ReturnType<typeof shootingStars>
  let programme = $state.raw(untrack(() => new Programme(seed, selectedAuthors(host))))
  const audio = new WatchAudio()
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const statusNames = { connecting: 'Connecting', live: 'Live', offline: 'Offline', disabled: 'Snapshot' }
  const clock = () => new Date().toISOString().slice(11, 19)
  let time = $state(clock())
  let status = $state<FeedStatus>('connecting')
  let panel = $state.raw<Panel | null>(null)
  let groups = $state.raw<string[]>([])
  let cursor = $state(0)
  let kind = $derived<Scene>(panel?.kind ?? 'overview')
  let chosen = $derived(panel?.rows[cursor] ?? null)
  let accent = $derived(panel?.monitor?.tone ?? scenes[kind].color)
  let counts = $state.raw(kinds.map(() => 0))
  let playing = $state(!reduced.matches)
  let flat = $state(false)
  let sound = $state(false)
  let volume = $state(55)
  let pending = false
  let elapsed = 0
  let duration = Infinity
  let settle = 0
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
    projection(next)
    void frame()
    audio.cue(flat ? 'map' : 'globe')
  }

  function badges() {
    counts = kinds.map((k) => programme.director.count(k))
    pending = false
  }
  function start(showing: Showing | null, satellite?: number) {
    const next = showing?.kind ?? 'overview'
    if (satellite === undefined && kind !== next) projection(scenes[next].flat)
    panel = showing ? present(seed, showing) : null
    groups = showing && (next === 'checks' || next === 'sweep') ? programme.groups(next) : []
    cursor = 0
    elapsed = settle = 0
    duration = panel ? Math.min(24, 7 + 2 * panel.rows.length) : Infinity
    badges()
    void frame(true, satellite)
    audio.cue(next)
  }
  function go(next: Kind, key?: string) {
    start(programme.show(next, key))
  }
  function skip(by: number) {
    const index = kind === 'overview' ? (by > 0 ? -1 : 0) : kinds.indexOf(kind)
    go(kinds[(index + by + kinds.length) % kinds.length]!)
  }
  function move(by: number) {
    if (!panel || groups.length < 2) return
    const index = (groups.indexOf(panel.key) + by + groups.length) % groups.length
    go(panel.kind, groups[index])
  }
  function pause(paused: boolean) {
    playing = !paused
    stars.pause(paused)
  }
  function select(index: number, manual = true, satellite?: number) {
    if (!panel?.rows[index]) return
    cursor = index
    if (manual) {
      pause(true)
      elapsed = (duration * index) / panel.rows.length
      audio.cue('select')
    } else audio.pulse((panel.rows[index].ms ?? 90) / 800)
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
  }
  function advance(dt: number) {
    elapsed += dt
    if (!panel) {
      // Gather the start of a burst into a group before leaving the overview.
      const next = programme.director.next()
      if (next && (settle += dt) >= 2) go(next)
    } else if (elapsed >= duration) {
      const next = programme.director.next(panel.kind)
      if (next) go(next)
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
    if (event.ctrlKey || event.metaKey || event.altKey || event.target instanceof HTMLInputElement) return
    if (event.key === ' ' && event.target instanceof HTMLButtonElement) return
    const actions: Record<string, () => void> = {
      ArrowLeft: () => skip(-1),
      ArrowRight: () => skip(1),
      ' ': () => pause(playing),
      m: toggleSound,
      g: () => view(!flat),
      r: () => frame(),
      f: fullscreen,
      '+': () => earth.zoom(0.1),
      '=': () => earth.zoom(0.1),
      '-': () => earth.zoom(-0.1),
      '0': () => {
        pause(true)
        start(null)
      },
    }
    const key = event.key.toLowerCase()
    const action = actions[key]
    if (Object.hasOwn(actions, key)) {
      event.preventDefault()
      action()
    } else if (/^[1-5]$/.test(key)) go(kinds[Number(key) - 1]!)
  }
  onMount(() => {
    stars = shootingStars(layer)
    resetEarth()
    void frame()
    let last = 0
    let animation = 0
    function draw(now: number) {
      animation = requestAnimationFrame(draw)
      if (document.hidden || now - last < 31) return
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0.034
      last = now
      if (pending) {
        badges()
        if (panel && (kind === 'checks' || kind === 'sweep')) groups = programme.groups(panel.kind)
      }
      if (playing) {
        advance(dt)
        stars.draw(dt)
      }
      chapters.style.setProperty('--progress', String(elapsed / duration))
      earth.draw(dt, playing)
    }
    const stop = watchLive(
      host,
      seed,
      (event) => {
        const before = programme.director.count('init')
        programme.enqueue(event)
        pending = true
        if (event.kind === 'init' && !reduced.matches && programme.director.count('init') > before)
          stars.push(event.relay.url)
      },
      (s) => (status = s),
      (authors) => {
        // Never replay or finish playing reports from a disabled monitor.
        stars.clear()
        programme = new Programme(seed, authors)
        resetEarth()
        start(null)
      },
    )
    animation = requestAnimationFrame(draw)
    const timer = setInterval(() => (time = clock()), 1000)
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
      clearInterval(timer)
      reduced.removeEventListener('change', reduce)
      stop()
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
  style:--accent={accent}
>
  <header>
    <a class="brand" href="/" data-astro-reload
      ><img src="/brand/mark-dark.svg" width="18" height="18" alt="" /><img
        width="153"
        height="18"
        src="/brand/wordmark-dark.svg"
        alt="nostr.watch"
      /></a
    >
    <a class="tv" href="/" data-astro-reload title="Exit Watch mode" aria-label="Exit Watch mode"
      ><Icon name="tv" /></a
    >
    <span class="mode">Watch mode</span>
    <div class="right">
      <span id="feed" data-status={status} title="NIP-66 feed from selected monitors"
        ><b></b>{statusNames[status]}</span
      >
      <time id="clock">{time} <span>UTC</span></time><span class="divider"></span>
      <div class="audio">
        <button id="sound" aria-label="Sound" aria-pressed={sound} title="Sound (M)" onclick={toggleSound}>
          <Icon name={sound ? 'sound' : 'mute'} /><span>Sound {sound ? 'on' : 'off'}</span>
        </button>
        <input
          id="volume"
          type="range"
          min="0"
          max="100"
          bind:value={volume}
          oninput={(e) => audio.setVolume(e.currentTarget.valueAsNumber / 100)}
          aria-label="Volume"
        />
      </div>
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
    <Details overview={programme.overview} {panel} {cursor} {groups} {status} {select} {move} />
    <div class="legend">
      <span><em></em>Relay</span><span><em></em>Monitor</span><span><em></em>{scenes[kind].label}</span>
    </div>
    <div class="zoom">
      <button id="plus" aria-label="Zoom in" title="Zoom in (+)" onclick={() => earth.zoom(0.1)}
        ><Icon name="plus" /></button
      >
      <button id="home" aria-label="Recenter" title="Recenter (R)" onclick={() => frame()}
        ><Icon name="target" /></button
      >
      <button id="minus" aria-label="Zoom out" title="Zoom out (−)" onclick={() => earth.zoom(-0.1)}
        ><Icon name="minus" /></button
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
    <div class="views">
      <button id="globe" aria-pressed={!flat} aria-label="Globe" title="Globe (G)" onclick={() => view(false)}
        ><Icon name="globe" /><span>Globe</span></button
      >
      <button id="map" aria-pressed={flat} aria-label="Map" title="Map (G)" onclick={() => view(true)}
        ><Icon name="map" /><span>Map</span></button
      >
    </div>
  </footer>
</div>
