import { afterEach, describe, expect, it, vi } from 'vitest'
import { WatchAudio } from './audio'

class FakeParam {
  value = 0
  cancelScheduledValues() {}
  setTargetAtTime(value: number) {
    this.value = value
  }
  setValueAtTime(value: number) {
    this.value = value
  }
  linearRampToValueAtTime() {}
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
  onended = null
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
