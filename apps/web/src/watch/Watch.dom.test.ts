import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/svelte'
import { tick } from 'svelte'
import type { FeedStatus, WatchEvent, WatchSeed } from './model.ts'

const mocks = vi.hoisted(() => ({
  feed: null as null | ((event: import('./model.ts').WatchEvent) => void),
  reset: null as null | ((authors: string[]) => void),
  stop: vi.fn(),
  earth: {
    configure: vi.fn(),
    resetZoom: vi.fn(),
    frame: vi.fn(),
    setAnimation: vi.fn(),
    draw: vi.fn(),
    prefer: vi.fn(),
    zoom: vi.fn(),
    destroy: vi.fn(),
  },
  audio: {
    enable: vi.fn(async () => true),
    disable: vi.fn(),
    configure: vi.fn(),
    cue: vi.fn(),
    pulseMs: vi.fn(),
    destroy: vi.fn(),
  },
}))
vi.mock('./live.ts', () => ({
  selectedAuthors: () => [],
  watchLive: (
    _host: HTMLElement,
    _seed: WatchSeed,
    event: (e: WatchEvent) => void,
    status: (s: FeedStatus) => void,
    reset: (authors: string[]) => void,
  ) => {
    mocks.feed = event
    mocks.reset = reset
    status('live')
    return mocks.stop
  },
}))
vi.mock('./earth.ts', () => ({ createEarth: () => mocks.earth }))
vi.mock('./reactions.ts', () => ({
  reactionRoutes: () => ({}),
  reactionChannel: () => ({ watch: vi.fn(), close: vi.fn() }),
}))
vi.mock('./profiles.ts', () => ({ watchProfiles: () => async () => null }))
vi.mock('./audio.ts', () => ({
  WatchAudio: class {
    enable = mocks.audio.enable
    disable = mocks.audio.disable
    configure = mocks.audio.configure
    cue = mocks.audio.cue
    pulseMs = mocks.audio.pulseMs
    destroy = mocks.audio.destroy
  },
}))

import Watch from './Watch.svelte'

const monitor = { key: 'a'.repeat(64), name: 'Test monitor', geo: [20, 10] as [number, number] }
const relay = (name: string) => ({
  url: `wss://${name}.example`,
  operator: 'b'.repeat(64),
  network: 'clearnet',
  geo: [40, 20] as [number, number],
  cc: 'US',
  family: 'strfry',
  version: '9.8.7',
})
const seed: WatchSeed = {
  at: Math.floor(Date.now() / 1000) - 60,
  network: {
    relays: 0,
    online: 0,
    stale: 0,
    offline: 0,
    operators: 0,
    monitors: 1,
    software: 0,
    medianOpen: null,
  },
  monitors: [monitor],
  operators: { ['b'.repeat(64)]: 'Test operator' },
  relays: [],
  software: [],
  changes: [],
  observations: [],
}
const makeEvent = (kind: WatchEvent['kind'], name = 'alpha'): WatchEvent => ({
  kind,
  at: Math.floor(Date.now() / 1000),
  relay: relay(name),
  monitor,
  ms: 42,
  ...(kind === 'update'
    ? {
        changes: [
          {
            url: `wss://${name}.example`,
            monitor: monitor.key,
            at: Math.floor(Date.now() / 1000),
            field: 'name',
            from: 'Old name',
            to: 'New name',
          },
        ],
      }
    : {}),
})

let frame: FrameRequestCallback | undefined
let timestamp = 0
const runFrames = async (count: number, interval = 100) => {
  for (let i = 0; i < count; i++) {
    const next = frame
    timestamp += interval
    next?.(timestamp)
  }
  await tick()
}
const query = (selector: string) => document.querySelector<HTMLElement>(selector)!
const chapter = (index: number) => query(`#chapters [data-idx="${index}"]`)
const scene = () => query('#watch').dataset.scene

beforeEach(() => {
  vi.clearAllMocks()
  frame = undefined
  timestamp = 0
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frame = callback
    return 1
  })
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }))
  Object.defineProperty(Element.prototype, 'getAnimations', { configurable: true, value: () => [] })
  Object.defineProperty(Element.prototype, 'animate', { configurable: true, value: () => ({}) })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function mount() {
  const host = document.createElement('div')
  return render(Watch, { host, seed })
}

describe('Watch', () => {
  it('shows the idle overview and lets every empty scene be inspected', async () => {
    mount()
    expect(scene()).toBe('overview')
    expect(query('#feed').textContent).toContain('Live')
    expect(query('#focus').textContent).toContain('Relays observed')
    for (const [index, kind] of ['checks', 'sweep', 'init', 'update', 'version'].entries()) {
      await fireEvent.click(chapter(index))
      expect(scene()).toBe(kind)
      expect(chapter(index).dataset.state).toBe('current')
      expect(query('#focus').textContent).toContain('Standing by')
    }
  })

  it('counts incoming data, presents each live scene, and supports selection', async () => {
    mount()
    await fireEvent.click(query('#play'))
    mocks.feed!(makeEvent('check'))
    mocks.feed!(makeEvent('check', 'beta'))
    mocks.feed!(makeEvent('init', 'gamma'))
    mocks.feed!(makeEvent('update', 'delta'))
    await runFrames(1)
    expect(
      [...document.querySelectorAll('#chapters button')].map((el) => el.getAttribute('data-count')),
    ).toEqual(['2', '2', '1', '1', '1'])
    await fireEvent.click(chapter(0))
    expect(query('#focus').textContent).toContain('Test operator')
    expect(query('#focus').textContent).toContain('alpha.example')
    await fireEvent.click(query('[data-row="1"]'))
    expect(query('[data-row="1"]').getAttribute('aria-pressed')).toBe('true')
    expect(query('#play').getAttribute('aria-label')).toBe('Play')
    await fireEvent.click(chapter(1))
    expect(query('#focus').textContent).toContain('Test monitor')
    await fireEvent.click(chapter(2))
    expect(query('#focus').textContent).toContain('gamma.example')
    await fireEvent.click(chapter(3))
    expect(query('#focus').textContent).toContain('New name')
    await fireEvent.click(chapter(4))
    expect(query('#focus').textContent).toContain('9.8.7')
  })

  it('flushes only the scene being left, including reports received while it was showing', async () => {
    mount()
    await fireEvent.click(query('#play'))
    const other = (name: string, operator: string) => {
      const event = makeEvent('check', name)
      event.relay.operator = operator.repeat(64)
      return event
    }
    mocks.feed!(makeEvent('check', 'alpha'))
    mocks.feed!(makeEvent('check', 'beta'))
    mocks.feed!(other('gamma', 'c'))
    await runFrames(1)
    expect(chapter(0).dataset.count).toBe('3')
    expect(chapter(1).dataset.count).toBe('3')
    await fireEvent.keyDown(window, { key: '1' })
    expect(scene()).toBe('checks')
    expect(chapter(0).dataset.count).toBe('1')
    await fireEvent.click(query('[data-row="1"]'))
    expect(chapter(0).dataset.count).toBe('1')

    mocks.feed!(other('delta', 'd'))
    await runFrames(1)
    expect(chapter(0).dataset.count).toBe('2')
    expect(chapter(1).dataset.count).toBe('4')
    await fireEvent.click(query('[aria-label="Next operator"]'))
    expect(scene()).toBe('checks')
    expect(query('#focus').textContent).toContain('gamma.example')
    expect(chapter(0).dataset.count).toBe('1')
    await fireEvent.click(query('[aria-label="Previous operator"]'))
    expect(query('#focus').textContent).toContain('alpha.example')
    expect(chapter(0).dataset.count).toBe('1')

    // The sweep is independent; leaving checks discards even its unseen operator.
    await fireEvent.keyDown(window, { key: '2' })
    expect(scene()).toBe('sweep')
    expect(chapter(0).dataset.count).toBe('0')
    expect(query('#focus').textContent).toContain('delta.example')
    expect(chapter(4).dataset.count).toBe('1')
    await fireEvent.keyDown(window, { key: '1' })
    expect(query('#focus').textContent).toContain('alpha.example') // replay remains available
    expect(chapter(0).dataset.count).toBe('0')

    mocks.feed!(other('fresh', 'e'))
    await runFrames(1)
    expect(chapter(0).dataset.count).toBe('1')
    expect(chapter(1).dataset.count).toBe('1')
    expect(chapter(4).dataset.count).toBe('1')
  })

  it('does not prolong an autoplay turn for more versions of the same scene', async () => {
    mount()
    await fireEvent.click(query('#play'))
    for (const [name, version] of [
      ['one', '1.2.3'],
      ['two', '2.3.4'],
    ]) {
      const event = makeEvent('update', name)
      event.relay.version = version
      event.changes = [
        {
          url: event.relay.url,
          monitor: monitor.key,
          at: event.at,
          field: 'version',
          from: '1.0',
          to: version,
        },
      ]
      mocks.feed!(event)
    }
    await runFrames(1)
    expect(chapter(3).dataset.count).toBe('2')
    expect(chapter(4).dataset.count).toBe('2')
    await fireEvent.keyDown(window, { key: '4' })
    await fireEvent.keyDown(window, { key: '5' })
    expect(scene()).toBe('version')
    expect(chapter(4).dataset.count).toBe('1')
    await fireEvent.click(query('#play'))
    await runFrames(95)
    expect(scene()).toBe('version')
    await runFrames(51, 1000)
    expect(scene()).toBe('overview')
    expect(chapter(4).dataset.count).toBe('0')
  })

  it('toggles trace style by button and keyboard, resetting the two-scene schedule', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    mount()
    expect(query('#watch').dataset.animation).toBe('projectile')
    expect(mocks.earth.setAnimation).toHaveBeenLastCalledWith('projectile')
    await fireEvent.keyDown(window, { key: '1' })
    await fireEvent.click(query('#traces'))
    expect(query('#watch').dataset.animation).toBe('fibre')
    expect(query('#traces').getAttribute('aria-label')).toContain('Projectile')
    expect(mocks.earth.setAnimation).toHaveBeenLastCalledWith('fibre')
    await fireEvent.keyDown(window, { key: '2' })
    await fireEvent.keyDown(window, { key: '3' })
    expect(query('#watch').dataset.animation).toBe('fibre')
    await fireEvent.keyDown(window, { key: '4' })
    expect(query('#watch').dataset.animation).toBe('projectile')
    expect(mocks.earth.setAnimation).toHaveBeenLastCalledWith('projectile')
    await fireEvent.keyDown(window, { key: 'T' })
    expect(query('#watch').dataset.animation).toBe('fibre')
    expect(mocks.earth.setAnimation).toHaveBeenLastCalledWith('fibre')
  })

  it('counts six scene entries but not pauses, selecting rows, paging, repeats, or overview', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.999)
    mount()
    await fireEvent.click(query('#play'))
    mocks.feed!(makeEvent('check', 'alpha'))
    mocks.feed!(makeEvent('check', 'beta'))
    const other = makeEvent('check', 'gamma')
    other.relay.operator = 'c'.repeat(64)
    mocks.feed!(other)
    await runFrames(1)
    await fireEvent.keyDown(window, { key: '1' }) // first scene
    await fireEvent.click(query('[data-row="1"]'))
    await fireEvent.click(query('[aria-label="Next operator"]'))
    await fireEvent.keyDown(window, { key: '1' }) // same scene
    await fireEvent.keyDown(window, { key: '0' }) // overview is not a scene
    expect(query('#watch').dataset.animation).toBe('projectile')
    for (const key of ['2', '3', '4', '5', '1']) await fireEvent.keyDown(window, { key })
    expect(query('#watch').dataset.animation).toBe('projectile')
    expect(mocks.earth.setAnimation).toHaveBeenCalledTimes(1)
    await fireEvent.keyDown(window, { key: '2' }) // seventh scene
    expect(query('#watch').dataset.animation).toBe('fibre')
    expect(mocks.earth.setAnimation).toHaveBeenLastCalledWith('fibre')
  })

  it('holds Overview for ten seconds and pauses on a manual Overview selection', async () => {
    mount()
    mocks.feed!(makeEvent('check', 'first'))
    await runFrames(10, 1000)
    expect(scene()).toBe('overview')
    await runFrames(1, 1000)
    expect(scene()).toBe('checks')
    await fireEvent.click(query('#overview'))
    expect(scene()).toBe('overview')
    expect(query('#play').getAttribute('aria-label')).toBe('Play')
    expect(query('#overview').getAttribute('aria-pressed')).toBe('true')
    await runFrames(30, 1000)
    expect(scene()).toBe('overview')
    await fireEvent.click(query('#play'))
    await runFrames(10, 1000)
    expect(scene()).toBe('overview')
    await runFrames(1, 1000)
    expect(scene()).toBe('sweep')
  })

  it('breaks at the first scene boundary after two minutes and resumes the rotation in order', async () => {
    mount()
    const report = (n: number) => {
      const event = makeEvent('check', 'relay' + n)
      event.relay.version = ''
      mocks.feed!(event)
    }
    report(0)
    await fireEvent.click(chapter(0))
    await runFrames(1, 1000)
    let before = scene()
    let seconds = 0
    while (scene() !== 'overview' && seconds < 150) {
      before = scene()
      report(++seconds)
      await runFrames(1, 1000)
    }
    expect(seconds).toBeGreaterThanOrEqual(120)
    expect(seconds).toBeLessThan(140)
    expect(scene()).toBe('overview')
    report(200)
    await runFrames(9, 1000)
    expect(scene()).toBe('overview')
    await runFrames(1, 1000)
    expect(scene()).toBe(before === 'checks' ? 'sweep' : 'checks')
  })

  it('autoplay skips empty queues and controls, reset, and teardown reach dependencies', async () => {
    const view = mount()
    mocks.feed!(makeEvent('init', 'arrival'))
    await runFrames(105)
    expect(scene()).toBe('init')
    await runFrames(56, 1000)
    expect(scene()).toBe('overview')
    await fireEvent.keyDown(window, { key: '2' })
    expect(scene()).toBe('sweep')
    await fireEvent.keyDown(window, { key: '0' })
    expect(scene()).toBe('overview')
    expect(query('#play').getAttribute('aria-label')).toBe('Play')
    await fireEvent.click(query('#plus'))
    await fireEvent.keyDown(window, { key: '-' })
    expect(mocks.earth.zoom.mock.calls.map(([n]) => n)).toEqual([0.1, -0.1])
    await fireEvent.click(query('#map'))
    expect(query('#watch').dataset.view).toBe('map')
    await fireEvent.click(query('#sound'))
    expect(query('#sound').getAttribute('aria-pressed')).toBe('true')
    await fireEvent.click(query('#sound'))
    expect(mocks.audio.disable).toHaveBeenCalledOnce()
    mocks.reset!([])
    await tick()
    expect(scene()).toBe('overview')
    expect(mocks.earth.destroy).toHaveBeenCalledOnce()
    view.unmount()
    expect(mocks.stop).toHaveBeenCalledOnce()
    expect(mocks.earth.destroy).toHaveBeenCalledTimes(2)
    expect(mocks.audio.destroy).toHaveBeenCalledOnce()
  })
})

it('previews timing without jumping to another report and applies feed changes in one reconnect', async () => {
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key),
    setItem: (key: string, value: string) => values.set(key, value),
  })
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value() {
      this.open = true
    },
  })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value() {
      this.open = false
    },
  })
  mount()
  mocks.feed!(makeEvent('check', 'apricot'))
  mocks.feed!(makeEvent('check', 'plum'))
  await fireEvent.click(chapter(0))
  await runFrames(31)
  const progress = () => Number(query('#chapters').style.getPropertyValue('--progress'))
  const before = progress()
  expect(before).toBeGreaterThan(0.25)
  await fireEvent.keyDown(window, { key: 'p' })
  const slide = async (name: string, value: number) =>
    fireEvent.input(query('#live-' + name), { target: { value: String(value) } })
  await slide('sceneMultiplier', 2)
  await runFrames(1)
  expect(progress()).toBeGreaterThan(before)
  expect(progress()).toBeLessThan(before + 0.04)
  expect(query('[data-row="0"]').getAttribute('aria-pressed')).toBe('true')
  await fireEvent.keyDown(window, { key: '2' })
  expect(scene()).toBe('checks')
  const section = async (name: string) =>
    fireEvent.click(
      [...document.querySelectorAll('#live-preferences .sections button')].find(
        (button) => button.textContent?.trim() === name,
      )!,
    )
  await section('Sound')
  await slide('volume', 23)
  expect(mocks.audio.configure).toHaveBeenLastCalledWith(expect.objectContaining({ volume: 23 }))
  expect(mocks.audio.enable).not.toHaveBeenCalled()
  await section('Data')
  await slide('lookbackMinutes', 11)
  await slide('lookbackMinutes', 13)
  await slide('retrySeconds', 30)
  expect(mocks.stop).not.toHaveBeenCalled()
  await fireEvent.click(query('#live-preferences .done'))
  await vi.waitFor(() => expect(mocks.stop).toHaveBeenCalledOnce())
  await tick()
  expect(scene()).toBe('overview')
  expect(chapter(1).dataset.count).toBe('0')
  expect(JSON.parse([...values.values()][0]!)).toMatchObject({
    lookbackMinutes: 13,
    retrySeconds: 30,
    sceneMultiplier: 2,
  })
})

it('plays complete operator turns under a single progress bar, then cycles reporting monitors', async () => {
  mount()
  for (const [i, name] of ['alpha', 'bravo', 'charlie', 'delta'].entries()) {
    const report = makeEvent('check', name)
    report.monitor = { ...monitor, key: String(i + 1).repeat(64), name: 'Station ' + i }
    report.relay.operator = (i < 2 ? 'b' : i === 2 ? 'c' : 'd').repeat(64)
    mocks.feed!(report)
  }
  await fireEvent.click(chapter(0))
  await runFrames(52)
  expect(query('[data-row="1"]').getAttribute('aria-pressed')).toBe('true')
  const progress = () => Number(query('#chapters').style.getPropertyValue('--progress'))
  const first = progress()
  await runFrames(48)
  expect(scene()).toBe('checks')
  expect(query('#focus').textContent).toContain('charlie.example')
  expect(progress()).toBeGreaterThan(first)
  expect(chapter(0).dataset.count).toBe('1')
  await runFrames(97)
  expect(query('#focus').textContent).toContain('delta.example')
  expect(chapter(0).dataset.count).toBe('0')
  await runFrames(97)
  expect(scene()).toBe('sweep')
  expect(query('#focus').textContent).toContain('Station 0')
  await runFrames(97)
  expect(scene()).toBe('sweep')
  expect(query('#focus').textContent).toContain('Station 1')
})
