import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  bounded,
  displaySetting,
  readWatchPreferences,
  saveWatchPreferences,
  traceRun,
  watchDefaults,
  watchPrefsKey,
  watchRanges,
  type RangeKey,
} from './preferences.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Live preferences', () => {
  it('round-trips every control, including fractional steps and locked modes', () => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key),
      setItem: (key: string, value: string) => store.set(key, value),
    })
    expect(readWatchPreferences()).toEqual(watchDefaults)
    expect(readWatchPreferences().showReactions).toBe(true)
    const changed = {
      ...watchDefaults,
      traces: 'fibre' as const,
      projection: 'map' as const,
      showReactions: false,
      customEmoji: false,
      starSpacing: 0.18,
      sceneMultiplier: 1.4,
    }
    expect(saveWatchPreferences(changed)).toBe(true)
    expect(readWatchPreferences()).toEqual(changed)
    for (const key of Object.keys(watchRanges) as RangeKey[]) {
      const { initial, min, max } = watchRanges[key]
      expect(bounded(key, initial)).toBe(initial)
      expect(bounded(key, -1000)).toBe(min)
      expect(bounded(key, max + 100)).toBe(max)
      expect(bounded(key, NaN)).toBe(initial)
      expect(displaySetting(key, initial)).toBeTruthy()
    }
    store.set(
      watchPrefsKey,
      JSON.stringify({
        projection: 'invalid',
        volume: 'false',
        traceMin: 11,
        traceMax: 2,
        starLength: 0.66,
        batchSize: 1000,
        unknown: true,
      }),
    )
    expect(readWatchPreferences()).toEqual({
      ...watchDefaults,
      traceMin: 11,
      traceMax: 11,
      starLength: 0.7,
      batchSize: 10,
    })
    store.set(watchPrefsKey, '{')
    expect(readWatchPreferences()).toEqual(watchDefaults)
  })
  it('survives blocked storage and keeps run lengths within both endpoints', () => {
    const blocked = () => {
      throw new Error('Storage disabled')
    }
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked })
    expect(readWatchPreferences()).toEqual(watchDefaults)
    expect(saveWatchPreferences(watchDefaults)).toBe(false)
    vi.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValueOnce(0.999)
    const settings = { ...watchDefaults, traceMin: 4, traceMax: 7 }
    expect(traceRun(settings)).toBe(4)
    expect(traceRun(settings)).toBe(7)
    expect(displaySetting('overviewInterval', 0)).toBe('Off')
    expect(displaySetting('overviewInterval', 75)).toBe('1 min 15 s')
    expect(displaySetting('traceMin', 1)).toBe('1 scene')
  })
})
