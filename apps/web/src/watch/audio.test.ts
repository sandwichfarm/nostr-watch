import { afterEach, describe, expect, it, vi } from 'vitest'
import { WatchAudio } from './audio'
import { watchDefaults } from './preferences.ts'

class FakeParam {
  value = 0
  cancelScheduledValues() {}
  setTargetAtTime(value: number) {
    this.value = value
  }
  setValueAtTime(value: number) {
    this.value = value
  }
  linearRampToValueAtTime = vi.fn()
  exponentialRampToValueAtTime() {}
}
class FakeGain {
  gain = new FakeParam()
  connect() {}
  disconnect() {}
}
class FakeOscillator {
  frequency = new FakeParam()
  type = 'sine'
  onended: (() => void) | null = null
  connect() {}
  disconnect() {}
  start = vi.fn()
  stop = vi.fn()
}
class FakeContext {
  static instances: FakeContext[] = []
  state = 'running'
  currentTime = 0
  destination = {}
  gains: FakeGain[] = []
  voices: FakeOscillator[] = []
  constructor() {
    FakeContext.instances.push(this)
  }
  createGain() {
    const gain = new FakeGain()
    this.gains.push(gain)
    return gain
  }
  createOscillator() {
    const voice = new FakeOscillator()
    this.voices.push(voice)
    return voice
  }
  resume = vi.fn(async () => {
    this.state = 'running'
  })
  suspend = vi.fn(async () => {
    this.state = 'suspended'
  })
  close = vi.fn(async () => {
    this.state = 'closed'
  })
}

function setup() {
  const doc = new EventTarget() as EventTarget & { hidden: boolean }
  doc.hidden = false
  vi.stubGlobal('document', doc)
  vi.stubGlobal('window', { AudioContext: FakeContext })
  return doc
}
afterEach(() => {
  vi.unstubAllGlobals()
  FakeContext.instances = []
})

describe('WatchAudio', () => {
  it('creates no context until enabled and handles unavailable audio', async () => {
    setup()
    const audio = new WatchAudio()
    audio.cue('sweep')
    expect(FakeContext.instances).toHaveLength(0)
    vi.stubGlobal('window', {})
    expect(await audio.enable()).toBe(false)
    audio.destroy()
  })

  it('plays restrained cues and pulses only when enabled and visible', async () => {
    const doc = setup()
    const audio = new WatchAudio()
    expect(await audio.enable()).toBe(true)
    const ctx = FakeContext.instances[0]
    audio.setVolume(2)
    expect(ctx.gains[0].gain.value).toBeCloseTo(0.16)
    audio.cue('sweep')
    expect(ctx.voices.map((voice) => voice.frequency.value)).toEqual([587, 784])
    audio.pulse(1)
    expect(ctx.voices[2].frequency.value).toBe(440)
    doc.hidden = true
    doc.dispatchEvent(new Event('visibilitychange'))
    expect(ctx.gains[0].gain.value).toBe(0)
    expect(ctx.voices.every((voice) => voice.stop.mock.calls.length === 2)).toBe(true)
    audio.cue('checks')
    expect(ctx.voices).toHaveLength(3)
    audio.destroy()
  })

  it('applies audio preferences without enabling and maps milliseconds to pitch', async () => {
    setup()
    const audio = new WatchAudio()
    audio.configure({
      ...watchDefaults,
      volume: 25,
      pitchRange: 400,
      accentEvery: 2,
      cueLevel: 50,
      pulseLevel: 25,
    })
    audio.cue('checks')
    expect(FakeContext.instances).toHaveLength(0)
    await audio.enable()
    const ctx = FakeContext.instances[0]
    expect(ctx.gains[0].gain.value).toBeCloseTo(0.04)
    audio.cue('checks')
    expect(ctx.gains[1].gain.linearRampToValueAtTime).toHaveBeenCalledWith(0.12, expect.any(Number))
    ctx.voices.forEach((v) => v.onended?.())
    ctx.currentTime = 1
    audio.pulseMs(400)
    expect(ctx.voices.at(-1)?.frequency.value).toBe(440)
    expect(ctx.gains.at(-1)?.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0.02, expect.any(Number))
    ctx.voices.forEach((v) => v.onended?.())
    ctx.currentTime = 2
    audio.pulseMs(null)
    expect(ctx.voices.at(-2)?.type).toBe('triangle')
    audio.configure({ ...watchDefaults, accentEvery: 0, cueLevel: 0, pulseLevel: 0 })
    const count = ctx.voices.length
    ctx.currentTime = 3
    audio.cue('update')
    audio.pulseMs(100)
    expect(ctx.voices).toHaveLength(count)
    audio.disable()
    audio.configure(watchDefaults)
    ctx.currentTime = 4
    audio.pulseMs(100)
    expect(ctx.voices).toHaveLength(count)
    audio.destroy()
  })

  it('can disable accents independently of the pulse level', async () => {
    setup()
    const audio = new WatchAudio()
    audio.configure({ ...watchDefaults, accentEvery: 0 })
    await audio.enable()
    const ctx = FakeContext.instances[0]
    for (let i = 0; i < 8; i++) {
      ctx.currentTime = i
      audio.pulse(0.5)
      ctx.voices.at(-1)?.onended?.()
    }
    expect(ctx.voices).toHaveLength(8)
    expect(ctx.voices.every((v) => v.type === 'sine')).toBe(true)
    audio.destroy()
  })

  it('does not re-enable when destruction happens during activation', async () => {
    setup()
    let finish!: () => void
    const pending = new Promise<void>((resolve) => {
      finish = resolve
    })
    class DelayedContext extends FakeContext {
      override resume = vi.fn(() => pending)
    }
    vi.stubGlobal('window', { AudioContext: DelayedContext })
    const audio = new WatchAudio()
    const enabling = audio.enable()
    audio.destroy()
    finish()
    expect(await enabling).toBe(false)
    audio.cue('init')
    expect(FakeContext.instances[0].voices).toHaveLength(0)
  })

  it('removes its listener, closes the context, and cannot restart after destruction', async () => {
    const doc = setup()
    const audio = new WatchAudio()
    await audio.enable()
    const ctx = FakeContext.instances[0]
    audio.disable()
    doc.hidden = true
    doc.dispatchEvent(new Event('visibilitychange'))
    audio.destroy()
    const calls = ctx.resume.mock.calls.length
    doc.hidden = false
    doc.dispatchEvent(new Event('visibilitychange'))
    expect(ctx.resume).toHaveBeenCalledTimes(calls)
    expect(ctx.close).toHaveBeenCalledOnce()
    expect(await audio.enable()).toBe(false)
  })
})
