import { describe, expect, it } from 'vitest'
import { ScenePacing } from './pacing.ts'
import { watchDefaults } from './preferences.ts'
import { kinds } from './scene.ts'

describe('Watch pacing', () => {
  it('shortens every scene during a burst and slows down as the network quiets', () => {
    const pace = new ScenePacing()
    for (let i = 0; i < 400; i++) pace.record(1000)
    for (const kind of kinds) {
      const busy = pace.seconds(kind, 2, 0, 1000)
      const easing = pace.seconds(kind, 2, 0, 31_000)
      const quiet = pace.seconds(kind, 2, 0, 301_000)
      expect(busy).toBeLessThan(easing)
      expect(easing).toBeLessThan(quiet)
      expect(quiet - busy).toBeGreaterThan(5)
    }
    expect(pace.seconds('checks', 10, 0, 1000)).toBeGreaterThanOrEqual(12)
  })

  it('holds a unique release longest and gives fewer extra seconds for repeated announcements', () => {
    const pace = new ScenePacing()
    const [operator, sweep, launch, update, version] = kinds.map((k) => pace.seconds(k, 1, 0, 0))
    expect(Math.max(operator!, sweep!)).toBeLessThan(Math.min(launch!, update!))
    expect(Math.max(launch!, update!)).toBeLessThan(version!)
    expect(pace.seconds('version', 1, 10, 0)).toBeLessThan(version!)
    expect(pace.seconds('init', 1, 3, 0)).toBeLessThan(launch!)
  })
})

it('scales the complete adaptive duration while allowing separate rarity and traffic adjustments', () => {
  const pace = new ScenePacing()
  for (let i = 0; i < 80; i++) pace.record(1000)
  const baseline = kinds.map((k) => pace.seconds(k, 1, 0, 1000))
  pace.configure({ ...watchDefaults, sceneMultiplier: 1.6 }, 1000)
  kinds.forEach((k, i) => expect(pace.seconds(k, 1, 0, 1000)).toBeCloseTo(baseline[i]! * 1.6))
  pace.configure({ ...watchDefaults, versionBonus: 0, activityMemory: 10 }, 1000)
  expect(pace.seconds('version', 1, 0, 1000)).toBeCloseTo(pace.seconds('sweep', 1, 0, 1000))
  const half = pace.seconds('sweep', 1, 0, 11_000)
  pace.configure({ ...watchDefaults, activityMemory: 60 }, 11_000)
  expect(pace.seconds('sweep', 1, 0, 11_000)).toBeCloseTo(half)
  pace.configure({ ...watchDefaults, sensitivity: 0 }, 11_000)
  expect(pace.seconds('sweep', 1, 0, 11_000)).toBe(new ScenePacing().seconds('sweep', 1, 0, 0))
})
