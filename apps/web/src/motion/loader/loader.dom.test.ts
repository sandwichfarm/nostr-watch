import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createLoaderGate,
  HOST_ATTR,
  INTENSITY,
  luminance,
  paletteOf,
  rgbOf,
  type LoaderConfig,
  type LoaderStyle,
  type SceneModule,
  type SceneOpts,
} from './index'
import { CELLS, mount as mountMinimal } from './loader-minimal'
import { adoptLate, installChoreoRouter } from '../router'
import type { Gsap } from '../gsap'

const PALETTE = {
  primary: [1, 2, 3],
  accent: [4, 5, 6],
  live: [7, 8, 9],
  bg: [0, 0, 0],
  light: false,
} as const
const cfg = (over: Partial<LoaderConfig> = {}): LoaderConfig => ({
  enabled: true,
  style: 'hairlines',
  intensity: 'medium',
  delayMs: 200,
  ...over,
})
const hosts = () => document.querySelectorAll(`[${HOST_ATTR}]`)
const flush = () => new Promise((r) => setTimeout(r, 0))

function harness(
  config: LoaderConfig | null,
  scenes: Partial<Record<LoaderStyle, SceneModule | Error>> = {},
) {
  const timers: { fn: () => void; ms: number }[] = []
  const mounted: { style: string; opts: SceneOpts; destroy: ReturnType<typeof vi.fn> }[] = []
  const scene = (style: LoaderStyle): SceneModule =>
    ({
      mount: (host: HTMLElement, opts: SceneOpts) => {
        const destroy = vi.fn()
        mounted.push({ style, opts, destroy })
        host.append(document.createElement('canvas'))
        return { destroy, probe: () => 0.5 }
      },
    }) as SceneModule
  let resolveLoad: (() => void) | null = null
  const loads: LoaderStyle[] = []
  const gate = createLoaderGate({
    config: () => config,
    later: (fn, ms) => timers.push({ fn, ms }),
    palette: () => PALETTE,
    seed: () => 7,
    expose: true,
    load: async (style) => {
      loads.push(style)
      const s = scenes[style]
      if (s instanceof Error) throw s
      if (style === 'fluid') await new Promise<void>((r) => (resolveLoad = r)) // a slow download
      return s ?? scene(style)
    },
  })
  return { gate, timers, mounted, loads, release: () => resolveLoad?.() }
}

afterEach(() => {
  document.body.replaceChildren()
})

describe('loading graphic gate (qol #16)', () => {
  it('off: nothing is armed, nothing is fetched', () => {
    const h = harness(cfg({ enabled: false }))
    expect(h.gate.begin()).toBeNull()
    expect(harness(null).gate.begin()).toBeNull()
    expect(h.timers).toEqual([])
    expect(h.loads).toEqual([])
  })

  it('a fast navigation shows nothing and fetches nothing', async () => {
    const h = harness(cfg({ delayMs: 250 }))
    const nav = h.gate.begin()!
    expect(h.timers.map((t) => t.ms)).toEqual([250])
    nav.ready()
    h.timers[0]!.fn()
    await flush()
    expect(h.loads).toEqual([])
    expect(hosts().length).toBe(0)
  })

  it('a late one mounts the scene behind the page, then fades out and is torn down', async () => {
    const h = harness(cfg({ intensity: 'low' }))
    const nav = h.gate.begin({ still: true, speed: 2 })!
    h.timers[0]!.fn()
    await flush()
    expect(h.loads).toEqual(['hairlines'])
    const host = hosts()[0] as HTMLElement & { __probe?: () => number }
    expect(host.dataset.style).toBe('hairlines')
    expect(host.getAttribute('aria-hidden')).toBe('true')
    expect(host.style.position).toBe('fixed')
    expect(host.style.pointerEvents).toBe('none')
    expect(host.style.zIndex).toBe('0') // under the leaving page (the ghost is 1) and the shell chrome
    expect(host.__probe?.()).toBe(0.5)
    expect(h.mounted[0]!.opts).toEqual({
      palette: PALETTE,
      alpha: INTENSITY.low,
      still: true,
      speed: 2,
      seed: 7,
    })
    // Astro's swap replaces <body>: the loader is put back to finish its fade over the new page
    document.body.replaceChildren()
    nav.reattach()
    expect(host.isConnected).toBe(true)
    nav.ready()
    nav.ready() // idempotent
    expect(h.mounted[0]!.destroy).toHaveBeenCalledTimes(1) // no Web Animations in jsdom: removed at once
    expect(hosts().length).toBe(0)
    h.timers.at(-1)!.fn() // the hard cap after the fade finds nothing left
    nav.reattach()
    expect(hosts().length).toBe(0)
  })

  it('fades with the Web Animations API, scaled by the speed, and never outlives the fade', async () => {
    const h = harness(cfg())
    const anims: { opts: KeyframeAnimationOptions; a: { onfinish: null | (() => void) } }[] = []
    const animate = vi.fn(function (this: HTMLElement, _k: Keyframe[], opts: KeyframeAnimationOptions) {
      const a = { onfinish: null as null | (() => void) }
      anims.push({ opts, a })
      return a as unknown as Animation
    })
    HTMLElement.prototype.animate = animate as unknown as HTMLElement['animate']
    try {
      const nav = h.gate.begin({ speed: 2 })!
      h.timers[0]!.fn()
      await flush()
      expect(anims[0]!.opts.duration).toBe(440) // fade in, 220 ms × 2
      nav.ready()
      expect(anims[1]!.opts.duration).toBe(520)
      expect(hosts().length).toBe(1) // fading out
      expect(h.timers.at(-1)!.ms).toBe(640)
      anims[1]!.a.onfinish!()
      expect(hosts().length).toBe(0)
      expect(h.mounted[0]!.destroy).toHaveBeenCalledTimes(1)
      h.timers.at(-1)!.fn()
      expect(h.mounted[0]!.destroy).toHaveBeenCalledTimes(1)
    } finally {
      delete (HTMLElement.prototype as { animate?: unknown }).animate
    }
  })

  it('skips WebGL setup when data arrives during the preview fade', async () => {
    const h = harness(cfg())
    let finish!: () => void
    const finished = new Promise<void>((resolve) => (finish = resolve))
    HTMLElement.prototype.animate = (() => ({ finished })) as unknown as HTMLElement['animate']
    try {
      const nav = h.gate.begin()!
      h.timers[0]!.fn()
      await flush()
      expect(h.loads).toEqual(['hairlines'])
      expect(hosts()).toHaveLength(1)
      expect(h.mounted).toHaveLength(0)
      nav.ready()
      finish()
      await flush()
      expect(h.mounted).toHaveLength(0)
      nav.drop()
    } finally {
      delete (HTMLElement.prototype as { animate?: unknown }).animate
    }
  })

  it('the page arriving while the scene downloads: it never mounts', async () => {
    const h = harness(cfg({ style: 'fluid' }))
    const nav = h.gate.begin()!
    h.timers[0]!.fn()
    await flush()
    expect(h.loads).toEqual(['fluid'])
    expect(hosts()).toHaveLength(1) // the CSS mark paints even before the chunk arrives
    expect(hosts()[0]!.children).toHaveLength(0)
    nav.ready()
    h.release()
    await flush()
    expect(hosts().length).toBe(0)
    expect(h.mounted).toEqual([])
  })

  it('no WebGL or no chunk: the minimal mark instead', async () => {
    const broken: SceneModule = {
      mount: () => {
        throw new Error('no webgl')
      },
    }
    const h = harness(cfg(), { hairlines: broken })
    h.gate.begin()
    h.timers[0]!.fn()
    await flush()
    await flush()
    const host = hosts()[0] as HTMLElement
    expect(host.dataset.style).toBe('minimal')
    expect(host.dataset.fallback).toBe('hairlines')
    expect(h.mounted.map((m) => m.style)).toEqual(['minimal'])

    document.body.replaceChildren()
    const h2 = harness(cfg(), { hairlines: new Error('offline') })
    h2.gate.begin()
    h2.timers[0]!.fn()
    await flush()
    await flush()
    expect(h2.loads).toEqual(['hairlines', 'minimal'])
    expect((hosts()[0] as HTMLElement).dataset.style).toBe('minimal')

    document.body.replaceChildren()
    const h3 = harness(cfg({ style: 'minimal' }), { minimal: new Error('offline') })
    h3.gate.begin()
    h3.timers[0]!.fn()
    await flush()
    expect(hosts().length).toBe(0)
  })

  it('an interrupting navigation drops it at once', async () => {
    const h = harness(cfg())
    const nav = h.gate.begin()!
    h.timers[0]!.fn()
    await flush()
    nav.drop()
    expect(hosts().length).toBe(0)
    expect(h.mounted[0]!.destroy).toHaveBeenCalled()
  })
})

describe('loading graphic palette', () => {
  it('reads rgb, falls back when the browser cannot resolve a colour, and tells light from dark', () => {
    expect(rgbOf('rgb(10, 20, 30)', [0, 0, 0])).toEqual([10, 20, 30])
    expect(rgbOf('rgba(1 2 3 / 0.5)', [0, 0, 0])).toEqual([1, 2, 3])
    expect(rgbOf('', [9, 9, 9])).toEqual([9, 9, 9])
    expect(luminance([255, 255, 255])).toBeCloseTo(1)
    expect(luminance([0, 0, 0])).toBe(0)
    const p = paletteOf(document)
    expect(p.light).toBe(false) // jsdom resolves no tokens: the dark house colours
    expect(p.primary).toEqual([57, 255, 136])
    expect(document.body.children.length).toBe(0) // the probe is gone
  })
})

describe('minimal scene', () => {
  const opts: SceneOpts = { palette: PALETTE as never, alpha: 1, still: false, speed: 1.5, seed: 1 }
  it('draws the 3×3 mark (its unlit and highlight cells), sweeping, and removes itself', () => {
    const host = document.createElement('div')
    document.body.append(host)
    const animate = vi.fn(() => ({ cancel: vi.fn() }) as unknown as Animation)
    HTMLElement.prototype.animate = animate as unknown as HTMLElement['animate']
    try {
      const s = mountMinimal(host, opts)
      const cells = [...host.querySelectorAll<HTMLElement>('[data-cell]')]
      expect(cells.map((c) => c.dataset.cell)).toEqual([...CELLS])
      expect(cells[5]!.style.background).toBe('var(--live)')
      expect(animate).toHaveBeenCalledTimes(9)
      const timing = (animate.mock.calls[1] as unknown as [unknown, KeyframeAnimationOptions])[1]
      expect(timing).toMatchObject({ duration: 2100, delay: 135, iterations: Infinity })
      s.destroy()
      expect(host.children.length).toBe(0)
    } finally {
      delete (HTMLElement.prototype as { animate?: unknown }).animate
    }
  })
  it('reduced motion: a still mark', () => {
    const host = document.createElement('div')
    const s = mountMinimal(host, { ...opts, still: true })
    expect(host.querySelectorAll('[data-cell]').length).toBe(9)
    expect(s.probe?.()).toBe(0) // not in the document: nothing painted
    s.destroy()
  })
})

describe('router and the loading graphic', () => {
  const nav = (type: string, extra: Record<string, unknown> = {}) => Object.assign(new Event(type), extra)
  const G = {
    timeline: () => {
      const tl: Record<string, unknown> = {}
      for (const k of [
        'from',
        'to',
        'fromTo',
        'progress',
        'reverse',
        'play',
        'pause',
        'kill',
        'eventCallback',
      ])
        tl[k] = () => tl
      tl.timeScale = () => 1
      tl.duration = () => 1
      tl.getChildren = () => []
      return tl
    },
    to: () => {},
    fromTo: () => {},
    delayedCall: () => {},
  } as unknown as Gsap
  it('arms it at the click and keeps it through the swap until the page can enter', async () => {
    document.body.innerHTML = '<main><h1>a</h1></main>'
    const ready = vi.fn()
    const reattach = vi.fn()
    const drop = vi.fn()
    const begin = vi.fn(() => ({ ready, reattach, drop }))
    const r = installChoreoRouter({
      mode: () => 'reduced',
      speed: () => 1.5,
      loadG: async () => G,
      later: () => 0,
      loader: { begin },
    })
    let arrived = false
    const prep = nav('astro:before-preparation', {
      loader: async () => {
        await flush()
        arrived = true
      },
    })
    document.dispatchEvent(prep)
    const p = (prep as unknown as { loader: () => Promise<void> }).loader()
    expect(begin).toHaveBeenCalledWith({ still: true, speed: 1.5 })
    expect(ready).not.toHaveBeenCalled()
    await p
    expect(arrived).toBe(true)
    expect(ready).not.toHaveBeenCalled()
    const swap = nav('astro:before-swap', {
      swap: () => (document.body.innerHTML = '<main><h1>b</h1></main>'),
    })
    document.dispatchEvent(swap)
    ;(swap as unknown as { swap: () => void }).swap()
    expect(reattach).toHaveBeenCalled()
    await r.handlers.load()
    expect(ready).toHaveBeenCalledTimes(1)
    // a second navigation drops the first one's loader
    const prep2 = nav('astro:before-preparation', { loader: async () => {} })
    document.dispatchEvent(prep2)
    await (prep2 as unknown as { loader: () => Promise<void> }).loader()
    expect(drop).toHaveBeenCalledTimes(1)
    r.uninstall()
    expect(drop).toHaveBeenCalledTimes(2)
  })
  it('starts the fetch immediately and ignores a late animation import after an interruption', async () => {
    document.body.innerHTML = '<main>relays</main>'
    const fetched = vi.fn(async () => {})
    let finish!: (g: Gsap) => void
    const delayed = new Promise<Gsap>((resolve) => (finish = resolve))
    const r = installChoreoRouter({ mode: () => 'full', loadG: () => delayed })
    try {
      const first = nav('astro:before-preparation', { loader: fetched })
      document.dispatchEvent(first)
      const pending = (first as unknown as { loader: () => Promise<void> }).loader()
      expect(fetched).toHaveBeenCalledTimes(1)
      document.dispatchEvent(nav('astro:before-preparation', { loader: async () => {} }))
      finish(G)
      await pending
      expect(document.querySelector('.choreo-ghost')).toBeNull()
      expect(document.querySelector('main')!.textContent).toBe('relays')
    } finally {
      r.uninstall()
    }
  })
  it('waits for the replacement table and builds its enter only once', async () => {
    document.body.innerHTML = '<main><h1>relays</h1></main>'
    const ready = vi.fn()
    const timeline = vi.fn(G.timeline)
    const r = installChoreoRouter({
      mode: () => 'full',
      loadG: async () => ({ ...G, timeline }) as Gsap,
      later: () => 0,
      loader: { begin: () => ({ ready, reattach: vi.fn(), drop: vi.fn() }) },
      awaitIslands: '[data-static-relays], [data-static-table="monitors"]',
    })
    try {
      const prep = nav('astro:before-preparation', { loader: async () => {} })
      document.dispatchEvent(prep)
      await (prep as unknown as { loader: () => Promise<void> }).loader()
      const swap = nav('astro:before-swap', {
        swap: () =>
          (document.body.innerHTML = '<main><div><h1 data-static-table="monitors">build</h1></div></main>'),
      })
      document.dispatchEvent(swap)
      ;(swap as unknown as { swap: () => void }).swap()
      await r.handlers.load()
      expect(timeline).toHaveBeenCalledTimes(1) // exit only
      expect(ready).not.toHaveBeenCalled()
      const host = document.querySelector<HTMLElement>('main:not(.choreo-ghost) div')!
      host.innerHTML = '<h1>monitors</h1>'
      adoptLate(host)
      expect(ready).toHaveBeenCalledTimes(1)
      expect(timeline).toHaveBeenCalledTimes(2)
      expect(document.activeElement?.textContent).toBe('monitors')
    } finally {
      r.uninstall()
    }
  })
  // A cold cache (new script chunks after a deploy) makes astro:page-load late: the hold's cap comes before the
  // island wait ends, or before page-load itself. The page must never show under a loader that is still up, then
  // hide and enter again (a second load).
  const coldNav = async () => {
    const timers: { fn: () => void; ms: number }[] = []
    const ready = vi.fn()
    const timeline = vi.fn(G.timeline)
    const r = installChoreoRouter({
      mode: () => 'full',
      loadG: async () => ({ ...G, timeline }) as Gsap,
      later: (fn, ms) => timers.push({ fn, ms }),
      loader: { begin: () => ({ ready, reattach: vi.fn(), drop: vi.fn() }) },
      awaitIslands: '[data-static-relays], [data-static-table="monitors"]',
    })
    document.body.innerHTML = '<main><h1>relays</h1></main>'
    const prep = nav('astro:before-preparation', { loader: async () => {} })
    document.dispatchEvent(prep)
    await (prep as unknown as { loader: () => Promise<void> }).loader()
    const swap = nav('astro:before-swap', {
      swap: () =>
        (document.body.innerHTML = '<main><div><h1 data-static-table="monitors">build</h1></div></main>'),
    })
    document.dispatchEvent(swap)
    const before = timers.length
    ;(swap as unknown as { swap: () => void }).swap()
    const cap = timers.slice(before).find((t) => t.ms === 2500)!
    const held = () => document.documentElement.classList.contains('nw-held')
    return { r, timers, ready, timeline, cap, held }
  }
  it('the hold cap during the island wait enters and ends the loader together, once', async () => {
    const { r, timers, ready, timeline, cap, held } = await coldNav()
    try {
      await r.handlers.load()
      const wait = timers.find((t) => t.ms === 1500)!
      expect(held()).toBe(true)
      expect(ready).not.toHaveBeenCalled()
      cap.fn() // the table is still loading when the cap comes
      expect(held()).toBe(false)
      expect(ready).toHaveBeenCalledTimes(1)
      expect(timeline).toHaveBeenCalledTimes(2) // exit, then one enter
      wait.fn() // the island wait ending later plays no second enter
      expect(timeline).toHaveBeenCalledTimes(2)
      expect(ready).toHaveBeenCalledTimes(1)
    } finally {
      r.uninstall()
      document.documentElement.classList.remove('nw-pre-enter', 'nw-held')
    }
  })
  it('the hold cap before page-load ends the loader; that page-load plays no enter over the shown page', async () => {
    const { r, ready, timeline, cap, held } = await coldNav()
    try {
      cap.fn() // the page's scripts are still downloading
      expect(held()).toBe(false)
      expect(ready).toHaveBeenCalledTimes(1)
      await r.handlers.load()
      expect(held()).toBe(false)
      expect(timeline).toHaveBeenCalledTimes(1) // the exit only
      expect(document.activeElement?.textContent).toBe('build')
    } finally {
      r.uninstall()
      document.documentElement.classList.remove('nw-pre-enter', 'nw-held')
    }
  })
  it('a failed fetch still marks it ready; motion off never arms it', async () => {
    document.body.innerHTML = '<main><h1>a</h1></main>'
    const ready = vi.fn()
    const begin = vi.fn(() => ({ ready, reattach: vi.fn(), drop: vi.fn() }))
    const r = installChoreoRouter({
      mode: () => 'full',
      loadG: async () => G,
      later: () => 0,
      loader: { begin },
    })
    const prep = nav('astro:before-preparation', {
      loader: async () => {
        throw new Error('offline')
      },
    })
    document.dispatchEvent(prep)
    await expect((prep as unknown as { loader: () => Promise<void> }).loader()).rejects.toThrow('offline')
    expect(ready).toHaveBeenCalledTimes(1)
    expect(begin).toHaveBeenCalledWith({ still: false, speed: 1 })
    r.uninstall()
    const off = installChoreoRouter({ mode: () => 'off', loadG: async () => G, loader: { begin } })
    const p3 = nav('astro:before-preparation', { loader: async () => {} })
    document.dispatchEvent(p3)
    await (p3 as unknown as { loader: () => Promise<void> }).loader()
    expect(begin).toHaveBeenCalledTimes(1)
    off.uninstall()
  })
})
