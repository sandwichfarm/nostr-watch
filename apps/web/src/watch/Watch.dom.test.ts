import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/svelte'
import { tick } from 'svelte'
import type { FeedStatus, WatchEvent, WatchSeed } from './model.ts'

const mocks = vi.hoisted(() => ({
  feed: null as null | ((event: import('./model.ts').WatchEvent) => void),
  reset: null as null | ((authors: string[]) => void),
  stop: vi.fn(),
  earth: { frame: vi.fn(), draw: vi.fn(), prefer: vi.fn(), zoom: vi.fn(), destroy: vi.fn() },
  audio: {
    enable: vi.fn(async () => true),
    disable: vi.fn(),
    setVolume: vi.fn(),
    cue: vi.fn(),
    pulse: vi.fn(),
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
vi.mock('./audio.ts', () => ({
  WatchAudio: class {
    enable = mocks.audio.enable
    disable = mocks.audio.disable
    setVolume = mocks.audio.setVolume
    cue = mocks.audio.cue
    pulse = mocks.audio.pulse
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
const runFrames = async (count: number) => {
  for (let i = 0; i < count; i++) {
    const next = frame
    timestamp += 100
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

  it('autoplay skips empty queues and controls, reset, and teardown reach dependencies', async () => {
    const view = mount()
    mocks.feed!(makeEvent('init', 'arrival'))
    await runFrames(22)
    expect(scene()).toBe('init')
    await runFrames(95)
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
