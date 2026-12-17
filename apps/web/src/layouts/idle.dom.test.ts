import { afterEach, describe, expect, it, vi } from 'vitest'
import { deferIslands, whenIdle, whenVisible } from './idle.ts'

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
})
