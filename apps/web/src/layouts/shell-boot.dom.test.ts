import { describe, expect, it, vi } from 'vitest'

const current = vi.fn(() => ({ tl: 1 }))
vi.mock('../motion/index.ts', () => ({
  installChoreoRouter: vi.fn(() => ({ current })),
  audit: vi.fn(() => []),
  loadGsap: vi.fn(),
}))
vi.mock('../prefs/index.ts', () => ({ prefs: () => ({ get: () => 'cascade' }) }))

describe('shell boot', () => {
  it('installs the choreo router once and exposes the e2e hook', async () => {
    const motion = await import('../motion/index.ts')
    const { installShell } = await import('./shell-boot.ts')
    history.replaceState(null, '', '/?e2e')
    installShell()
    installShell()
    expect(motion.installChoreoRouter).toHaveBeenCalledTimes(1)
    const deps = vi.mocked(motion.installChoreoRouter).mock.calls[0]![0]
    document.documentElement.dataset.motion = 'reduced'
    expect(deps.mode()).toBe('reduced')
    expect(deps.concept?.()).toBe('cascade')
    void deps.loadG?.()
    expect(motion.loadGsap).toHaveBeenCalled()
    const hook = (window as unknown as { __nwChoreo: { audit: (e: Element) => unknown } }).__nwChoreo
    expect(hook.audit(document.body)).toEqual([])
  })
})
