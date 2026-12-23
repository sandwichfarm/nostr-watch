import { afterEach, expect, it, vi } from 'vitest'
import { watchDefaults } from './preferences.ts'
import { shootingStars, trajectory } from './stars.ts'

afterEach(() => vi.unstubAllGlobals())

it('applies speed, length, spacing and queue limits, and clears active stars when disabled', () => {
  const animated = vi.fn((_frames: Keyframe[], _options: KeyframeAnimationOptions) => ({
    cancel: vi.fn(),
    pause: vi.fn(),
    play: vi.fn(),
  }))
  const children: { style: Record<string, string>; animate: typeof animated; remove: () => void }[] = []
  vi.stubGlobal('document', { createElement: () => ({ style: {}, animate: animated, remove() {} }) })
  const animation = { cancel: vi.fn(), pause: vi.fn(), play: vi.fn() }
  const layer = {
    getBoundingClientRect: () => ({ width: 100, height: 100 }),
    append: (star: (typeof children)[number]) => children.push(star),
    getAnimations: () => [animation],
    replaceChildren: () => {
      children.length = 0
    },
  } as unknown as HTMLElement
  const stars = shootingStars(layer)
  stars.configure({ ...watchDefaults, starSpeed: 2, starLength: 2, starSpacing: 1, starLimit: 2 })
  stars.push('one')
  stars.push('two')
  stars.push('three')
  stars.draw(0)
  const path = trajectory('one')
  expect(animated.mock.calls[0][1]).toMatchObject({ duration: path.duration / 2 })
  expect(parseFloat(children[0].style.width)).toBeCloseTo(
    Math.hypot(path.dx * 100, path.dy * 100) * path.length * 2,
  )
  stars.draw(0.5)
  expect(children).toHaveLength(1)
  stars.draw(0.5)
  stars.draw(1)
  expect(children).toHaveLength(2)
  stars.push('four')
  stars.configure({ ...watchDefaults, starLimit: 0 })
  expect(animation.cancel).toHaveBeenCalledOnce()
  expect(children).toHaveLength(0)
  stars.push('five')
  stars.draw(10)
  expect(children).toHaveLength(0)
})
