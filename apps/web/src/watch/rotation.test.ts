import { describe, expect, it } from 'vitest'
import { fitGroups, groupDuration, groupRows, GroupRotation } from './rotation.ts'
import { watchDefaults } from './preferences.ts'

const available = [
  { key: 'one', relays: 1 },
  { key: 'large', relays: 5 },
  { key: 'two', relays: 2 },
  { key: '', relays: 1 },
]
const settings = { ...watchDefaults, relayDwell: 2, groupMinimum: 3 }

describe('check scene rotation', () => {
  it('uses the entire displayed list cost and fits smaller groups in the remaining time', () => {
    const seen = new Set<string>()
    expect(fitGroups('checks', available, seen, 10, settings)).toEqual({ keys: ['one', 'two', ''], used: 10 })
    expect(fitGroups('checks', available, seen, 20, settings)).toEqual({
      keys: ['one', 'large', 'two', ''],
      used: 20,
    })
    expect(groupRows('checks', 9, 5)).toBe(9)
    expect(groupRows('checks', 123, 5)).toBe(5)
    expect(groupRows('sweep', 9, 5)).toBe(5)
    expect(groupDuration(4, { ...settings, sceneMultiplier: 3 })).toBe(8)
    expect(groupDuration(1, watchDefaults)).toBeCloseTo(9.6)
    expect(groupDuration(5, watchDefaults)).toBeCloseTo(24)
    expect(groupDuration(5, { ...watchDefaults, rotationSpeed: 3 })).toBeCloseTo(8)
  })

  it('replans for arrivals without rewinding or awarding a second turn to the same group', () => {
    const rotation = new GroupRotation('checks', 10)
    rotation.shown.add('one')
    rotation.plan(available, 3, 0, settings)
    expect(rotation.progress(2)).toBeCloseTo(0.2)
    rotation.plan(available, 3, 2, settings)
    expect(rotation.progress(2)).toBeCloseTo(0.2)
    expect(rotation.finish(3)).toBe('two')
    rotation.shown.add('two')
    rotation.plan(available, 4, 0, settings)
    expect(rotation.progress(2)).toBeCloseTo(0.5)
    expect(rotation.finish(4)).toBe('')
    rotation.shown.add('')
    rotation.plan(available, 3, 0, settings)
    expect(rotation.progress(3)).toBe(1)
    expect(rotation.finish(3)).toBeUndefined()
  })

  it('a shorter scene finishes the active participant, even if it is already over budget', () => {
    const rotation = new GroupRotation('sweep', 20)
    rotation.shown.add('large')
    rotation.plan(available, 10, 0, settings)
    const progress = rotation.progress(6)
    rotation.resize(0.25)
    rotation.plan(available, 10, 6, settings)
    expect(rotation.progress(6)).toBe(progress)
    expect(rotation.progress(9)).toBeLessThan(1)
    expect(rotation.progress(10)).toBe(1)
    expect(rotation.finish(10)).toBeUndefined()
  })
})
