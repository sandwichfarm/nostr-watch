import { afterEach, describe, expect, it } from 'vitest'
import { SCALE_REF, bootScale, fitScale } from './scale-boot'
import { cssRect, uiZoom } from './scale'
import { HEAD_SCRIPT } from './head-script'

type FakeWin = Window & { fire(): void; set(w: number, h: number, dpr?: number, screen?: string): void }

function fakeWin(w: number, h: number, dpr = 1): FakeWin {
  const fns: Array<() => void> = []
  type Fake = {
    innerWidth: number
    innerHeight: number
    devicePixelRatio: number
    screen: { width: number; height: number }
    addEventListener(type: string, fn: () => void): void
    fire(): void
    set(w: number, h: number, dpr?: number, screen?: string): void
  }
  const win: Fake = {
    innerWidth: w,
    innerHeight: h,
    devicePixelRatio: dpr,
    screen: { width: 3840, height: 2160 },
    addEventListener: (_: string, fn: () => void) => void fns.push(fn),
    fire: () => fns.forEach((f) => f()),
    set(nw: number, nh: number, ndpr = win.devicePixelRatio, screen?: string) {
      win.innerWidth = nw
      win.innerHeight = nh
      win.devicePixelRatio = ndpr
      if (screen) {
        const [sw, sh] = screen.split('x').map(Number)
        win.screen = { width: sw!, height: sh! }
      }
      win.fire()
    },
  }
  return win as unknown as FakeWin
}

/** jsdom has no CSS zoom: a root that claims standardized zoom support */
function zoomRoot(): HTMLElement {
  const root = document.createElement('html')
  Object.defineProperty(root, 'currentCSSZoom', { value: 1, configurable: true })
  return root
}
const zoomOf = (root: HTMLElement) => root.style.getPropertyValue('--ui-zoom')

afterEach(() => {
  delete (document.documentElement as { currentCSSZoom?: number }).currentCSSZoom
})

describe('fitScale', () => {
  it('leaves laptop-sized and smaller viewports alone', () => {
    expect(fitScale(1720, 960, SCALE_REF, 1)).toBe(1)
    expect(fitScale(1440, 820, SCALE_REF, 1)).toBe(1)
    expect(fitScale(390, 844, SCALE_REF, 1)).toBe(1)
    // wide but not tall (a 1080p browser window): height bounds it
    expect(fitScale(1920, 960, SCALE_REF, 1)).toBe(1)
  })
  it('fits the smaller axis on large viewports, capped', () => {
    expect(fitScale(3771, 1988, SCALE_REF, 1)).toBe(2.07)
    expect(fitScale(2560, 1440, SCALE_REF, 1)).toBe(1.48)
    expect(fitScale(5120, 1440, SCALE_REF, 1)).toBe(1.5) // ultrawide: bounded by height
    expect(fitScale(10000, 10000, SCALE_REF, 1)).toBe(SCALE_REF.max)
  })
})

describe('bootScale', () => {
  it('sets --ui-zoom on large viewports and clears it when the window shrinks', () => {
    const root = zoomRoot()
    const win = fakeWin(3771, 1988)
    expect(bootScale(SCALE_REF, fitScale, win, root)).toBe(2.07)
    expect(zoomOf(root)).toBe('2.07')
    win.set(1500, 900)
    expect(zoomOf(root)).toBe('')
  })
  it('does nothing without standardized zoom', () => {
    const root = document.createElement('html')
    expect(bootScale(SCALE_REF, fitScale, fakeWin(3771, 1988), root)).toBe(1)
    expect(zoomOf(root)).toBe('')
  })
  it('respects the off pref, and re-fits when it changes', async () => {
    const root = zoomRoot()
    root.setAttribute('data-scale', 'off')
    bootScale(SCALE_REF, fitScale, fakeWin(3771, 1988), root)
    expect(zoomOf(root)).toBe('')
    root.setAttribute('data-scale', 'auto')
    await Promise.resolve()
    expect(zoomOf(root)).toBe('2.07')
  })
  it('puts the zoom back after a soft navigation rewrites the style attribute', async () => {
    const root = zoomRoot()
    bootScale(SCALE_REF, fitScale, fakeWin(3771, 1988), root)
    root.removeAttribute('style')
    await Promise.resolve()
    expect(zoomOf(root)).toBe('2.07')
  })
  it('lets browser zoom through: the auto scale holds while ctrl +/- changes dpr and the viewport', () => {
    const root = zoomRoot()
    const win = fakeWin(3771, 1988)
    bootScale(SCALE_REF, fitScale, win, root)
    win.set(3771 / 1.25, 1988 / 1.25, 1.25) // ctrl + to 125%
    expect(zoomOf(root)).toBe('2.07')
    win.set(3771 / 0.8, 1988 / 0.8, 0.8) // ctrl - to 80%
    expect(zoomOf(root)).toBe('2.07')
  })
  it('stops absorbing browser zoom at the smallest desktop layout', () => {
    expect(fitScale(3771 / 2, 1988 / 2, SCALE_REF, 2)).toBe(1.38) // ctrl + to 200%: a 1366 × 720 layout
    expect(fitScale(1720, 960, SCALE_REF, 2)).toBe(1.33) // 200% on a laptop-sized window: 1290 × 720
    expect(fitScale(1200, 700, SCALE_REF, 3)).toBe(1) // never below the floor
  })
  it('re-bases on a different screen', () => {
    const root = zoomRoot()
    const win = fakeWin(3771, 1988)
    bootScale(SCALE_REF, fitScale, win, root)
    win.set(1440, 860, 2, '1512x982') // moved to a laptop's retina display
    expect(zoomOf(root)).toBe('')
  })
})

describe('layout px helpers', () => {
  it('convert visual rects by the page zoom', () => {
    Object.defineProperty(document.documentElement, 'currentCSSZoom', { value: 2, configurable: true })
    const el = document.createElement('div')
    el.getBoundingClientRect = () => new DOMRect(200, 100, 80, 40)
    expect(uiZoom()).toBe(2)
    const r = cssRect(el)
    expect([r.left, r.top, r.width, r.height, r.bottom]).toEqual([100, 50, 40, 20, 70])
  })
  it('pass rects through unscaled', () => {
    const el = document.createElement('div')
    el.getBoundingClientRect = () => new DOMRect(200, 100, 80, 40)
    expect(cssRect(el).left).toBe(200)
  })
})

describe('head script', () => {
  it('inlines the scale step self-contained', () => {
    expect(HEAD_SCRIPT).toContain('--ui-zoom')
    expect(HEAD_SCRIPT).toContain('(function bootScale(')
    expect(HEAD_SCRIPT).toContain('{w:1720,h:960,minW:1280,minH:720,max:3}')
  })
})
