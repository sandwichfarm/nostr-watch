import { beforeEach, describe, expect, it, vi } from 'vitest'

const current = vi.fn(() => ({ tl: 1 }))
const handlers = { prep: vi.fn(), swap: vi.fn(), load: vi.fn() }
vi.mock('../motion/index.ts', () => ({
  installChoreoRouter: vi.fn(() => ({ current, handlers })),
  audit: vi.fn(() => []),
  loadGsap: vi.fn(),
}))
vi.mock('../prefs/index.ts', () => ({ prefs: () => ({ get: () => 'cascade' }) }))
const bootRuntime = vi.fn(async () => 'memory')
vi.mock('./runtime-boot.ts', () => ({ bootRuntime }))

type Nav = Event & { loader?: () => Promise<void>; swap?: () => void; direction?: string }
const flush = () => new Promise((r) => setTimeout(r, 5))

describe('shell boot', () => {
  beforeEach(() => vi.clearAllMocks())

  it('forwards a navigation that starts before the router loaded, through Astro’s loader', async () => {
    const { installShell } = await import('./shell-boot.ts')
    const motion = await import('../motion/index.ts')
    installShell()
    installShell()
    const orig = vi.fn(async () => {})
    const e = Object.assign(new Event('astro:before-preparation'), { loader: orig, direction: 'back' }) as Nav
    document.dispatchEvent(e)
    expect(e.loader).not.toBe(orig)
    handlers.prep.mockImplementation((ev: Nav) => {
      const o = ev.loader!
      ev.loader = async () => o()
    })
    await e.loader!()
    expect(motion.installChoreoRouter).toHaveBeenCalledTimes(1)
    expect(handlers.prep.mock.calls[0]![0]).toMatchObject({ direction: 'back' })
    expect(orig).toHaveBeenCalled()
    // loaded: later events go straight to the router
    document.dispatchEvent(new Event('astro:before-preparation'))
    document.dispatchEvent(new Event('astro:before-swap'))
    document.dispatchEvent(new Event('astro:page-load'))
    expect(handlers.prep).toHaveBeenCalledTimes(2)
    expect(handlers.swap).toHaveBeenCalledTimes(1)
    expect(handlers.load).toHaveBeenCalledTimes(1)
    const deps = vi.mocked(motion.installChoreoRouter).mock.calls[0]![0]
    document.documentElement.dataset.motion = 'reduced'
    expect(deps.mode()).toBe('reduced')
    expect(deps.concept?.()).toBe('cascade')
    expect(deps.listen).toBe(false)
    void deps.loadG?.()
    expect(motion.loadGsap).toHaveBeenCalled()
  })

  it('exposes the e2e hook in dev', async () => {
    const { installMotion } = await import('./motion-boot.ts')
    history.replaceState(null, '', '/?e2e')
    installMotion()
    const hook = (window as unknown as { __nwChoreo: { audit: (e: Element) => unknown } }).__nwChoreo
    expect(hook.audit(document.body)).toEqual([])
  })

  it('boots the runtime once, at idle', async () => {
    const { scheduleRuntime } = await import('./shell-boot.ts')
    scheduleRuntime()
    scheduleRuntime()
    await flush()
    expect(bootRuntime).toHaveBeenCalledTimes(1)
  })
})

describe('shell boot before the router loads', () => {
  it('carries pre-paint attrs across a swap and loads the router on page-load', async () => {
    vi.resetModules()
    const { installShell } = await import('./shell-boot.ts')
    const motion = await import('../motion/index.ts')
    installShell()
    const root = document.documentElement
    root.dataset.scheme = 'dark'
    const e = Object.assign(new Event('astro:before-swap'), {
      swap: () => root.removeAttribute('data-scheme'),
    }) as Nav
    document.dispatchEvent(e)
    e.swap!()
    expect(root.dataset.scheme).toBe('dark')
    document.dispatchEvent(Object.assign(new Event('astro:before-preparation'), {}))
    root.dataset.motion = 'off'
    root.classList.add('nw-pre-enter')
    document.dispatchEvent(new Event('astro:page-load'))
    expect(root.classList.contains('nw-pre-enter')).toBe(false) // <main> never waits for the router chunk
    await flush()
    expect(motion.installChoreoRouter).toHaveBeenCalled()
  })
})
