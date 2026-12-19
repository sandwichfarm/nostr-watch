import { afterEach, describe, expect, it, vi } from 'vitest'
import { deferIslands, whenIdle, whenVisible } from './idle.ts'
import { queuePresses } from './press-queue.ts'

const flush = () => new Promise((r) => setTimeout(r, 5))

describe('idle helpers', () => {
  afterEach(() => {
    document.body.replaceChildren()
    vi.unstubAllGlobals()
  })

  it('whenIdle uses requestIdleCallback with a timeout, else a timer', async () => {
    const ric = vi.fn((fn: () => void) => (fn(), 1))
    vi.stubGlobal('requestIdleCallback', ric)
    const fn = vi.fn()
    whenIdle(fn, 900)
    expect(ric).toHaveBeenCalledWith(fn, { timeout: 900 })
    vi.unstubAllGlobals()
    vi.stubGlobal('requestIdleCallback', undefined)
    const late = vi.fn()
    whenIdle(late)
    await flush()
    expect(late).toHaveBeenCalled()
  })

  it('whenVisible fires once on intersection and falls back to idle', async () => {
    let cb: (e: { isIntersecting: boolean }[]) => void = () => {}
    const disconnect = vi.fn()
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(f: typeof cb) {
          cb = f
        }
        observe() {}
        disconnect = disconnect
      },
    )
    const fn = vi.fn()
    whenVisible([], fn)
    whenVisible([document.body], fn)
    cb([{ isIntersecting: false }])
    expect(fn).not.toHaveBeenCalled()
    cb([{ isIntersecting: true }])
    expect(fn).toHaveBeenCalledTimes(1)
    expect(disconnect).toHaveBeenCalled()
    vi.stubGlobal('IntersectionObserver', undefined)
    const fb = vi.fn()
    whenVisible([document.body], fb)
    await flush()
    expect(fb).toHaveBeenCalled()
  })

  it('deferIslands loads once a placeholder exists, re-checking after swaps', async () => {
    const load = vi.fn(async () => {})
    deferIslands('[data-x]', load)
    await flush()
    expect(load).not.toHaveBeenCalled()
    document.body.innerHTML = '<div data-x></div>'
    document.dispatchEvent(new Event('astro:page-load'))
    await flush()
    document.dispatchEvent(new Event('astro:page-load'))
    await flush()
    expect(load).toHaveBeenCalledTimes(1)
    vi.stubGlobal('IntersectionObserver', undefined)
    const vis = vi.fn(async () => {})
    deferIslands('[data-x]', vis, 'visible')
    await flush()
    expect(vis).toHaveBeenCalledTimes(1)
  })

  it('a button pressed before the island mounted marks its host and loads at once', async () => {
    vi.stubGlobal('requestIdleCallback', () => 0) // idle never comes: only the click can load it
    const load = vi.fn(async () => {})
    document.body.innerHTML =
      '<div data-q><button>run</button></div><div data-q data-hydrated><button>b</button></div>'
    deferIslands('[data-q]', load, 'idle', document, queuePresses)
    await flush()
    expect(load).not.toHaveBeenCalled()
    const [a, b] = document.querySelectorAll<HTMLElement>('[data-q]')
    b!.querySelector('button')!.click() // a mounted island handles its own clicks
    expect(b!.dataset.queuedClick).toBeUndefined()
    expect(load).not.toHaveBeenCalled()
    a!.click() // not on a button
    expect(load).not.toHaveBeenCalled()
    a!.querySelector('button')!.click()
    expect(a!.dataset.queuedClick).toBe('1')
    expect(load).toHaveBeenCalledTimes(1)
  })
})
