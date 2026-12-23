import { watchDefaults, type WatchPreferences } from './preferences.ts'

export type WatchCue =
  | 'checks'
  | 'sweep'
  | 'init'
  | 'update'
  | 'version'
  | 'globe'
  | 'map'
  | 'select'
  | 'overview'

export class WatchAudio {
  private context: AudioContext | null = null
  private master: GainNode | null = null
  private enabled = false
  private destroyed = false
  private volume = watchDefaults.volume / 100
  private accentEvery = watchDefaults.accentEvery
  private pitchRange = watchDefaults.pitchRange
  private cueLevel = watchDefaults.cueLevel / 100
  private pulseLevel = watchDefaults.pulseLevel / 100
  private voices = new Set<OscillatorNode>()
  private lastPulse = -Infinity
  private lastCue = -Infinity
  private step = 0
  private generation = 0

  constructor() {
    if (typeof document !== 'undefined')
      document.addEventListener('visibilitychange', this.onVisibilityChange)
  }

  private onVisibilityChange = () => {
    if (!this.context) return
    if (document.hidden) {
      ++this.generation
      this._silence()
      this.context.suspend().catch(() => {})
    } else if (this.enabled) {
      const generation = this.generation
      this.context
        .resume()
        .then(() => {
          if (this.enabled && generation === this.generation && !document.hidden) this._level()
        })
        .catch(() => {})
    }
  }

  async enable(): Promise<boolean> {
    if (this.destroyed || typeof window === 'undefined' || typeof document === 'undefined' || document.hidden)
      return false
    const Audio =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Audio) return false
    try {
      if (!this.context) {
        this.context = new Audio()
        this.master = this.context.createGain()
        this.master.gain.value = 0
        this.master.connect(this.context.destination)
      }
    } catch {
      if (this.context) this.context.close().catch(() => {})
      this.context = null
      this.master = null
      return false
    }
    this.enabled = true
    const generation = ++this.generation
    if (document.hidden) return false
    try {
      await this.context.resume()
      if (!this.enabled || generation !== this.generation || document.hidden) {
        if (!this.enabled || document.hidden) await this.context.suspend()
        return false
      }
      this._level()
      return true
    } catch (_) {
      if (generation === this.generation) this.enabled = false
      return false
    }
  }

  disable() {
    this.enabled = false
    ++this.generation
    this._silence()
    if (this.context) this.context.suspend().catch(() => {})
  }

  destroy(): void {
    if (this.destroyed) return
    this.disable()
    this.destroyed = true
    if (typeof document !== 'undefined')
      document.removeEventListener('visibilitychange', this.onVisibilityChange)
    if (this.master) this.master.disconnect()
    if (this.context) this.context.close().catch(() => {})
  }

  configure(settings: WatchPreferences): void {
    this.setVolume(settings.volume / 100)
    this.accentEvery = Math.max(0, Math.floor(settings.accentEvery))
    this.pitchRange = Math.max(1, settings.pitchRange)
    this.cueLevel = Math.max(0, Math.min(1, settings.cueLevel / 100))
    this.pulseLevel = Math.max(0, Math.min(1, settings.pulseLevel / 100))
  }

  setVolume(value: number): void {
    const n = Number(value)
    this.volume = Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0
    this._level()
  }

  private _level(): void {
    if (!this.master || !this.context) return
    const now = this.context.currentTime
    const gain = this.enabled && !document.hidden ? this.volume * 0.16 : 0
    this.master.gain.cancelScheduledValues(now)
    this.master.gain.setTargetAtTime(gain, now, 0.025)
  }

  private _silence(): void {
    if (!this.context || !this.master) return
    const now = this.context.currentTime
    this.master.gain.cancelScheduledValues(now)
    this.master.gain.setValueAtTime(0, now)
    for (const voice of this.voices) {
      try {
        voice.stop(now)
      } catch (_) {}
    }
    this.voices.clear()
  }

  private _ready(): boolean {
    return (
      this.enabled &&
      !this.destroyed &&
      typeof document !== 'undefined' &&
      !document.hidden &&
      this.context !== null &&
      this.context.state === 'running'
    )
  }

  private _tone(
    frequency: number,
    delay: number,
    duration: number,
    level: number,
    type: OscillatorType = 'sine',
    bend = 1,
    multiplier = this.cueLevel,
  ): void {
    if (multiplier <= 0 || !this._ready() || !this.context || !this.master || this.voices.size >= 6) return
    const ctx = this.context
    const start = ctx.currentTime + delay
    const osc = ctx.createOscillator()
    const envelope = ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(frequency, start)
    osc.frequency.exponentialRampToValueAtTime(frequency * bend, start + duration)
    envelope.gain.setValueAtTime(0, start)
    envelope.gain.linearRampToValueAtTime(level * multiplier, start + 0.012)
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration)
    osc.connect(envelope)
    envelope.connect(this.master)
    this.voices.add(osc)
    osc.onended = () => {
      this.voices.delete(osc)
      osc.disconnect()
      envelope.disconnect()
    }
    osc.start(start)
    osc.stop(start + duration + 0.01)
  }

  cue(kind: WatchCue): void {
    if (!this._ready() || !this.context) return
    const now = this.context.currentTime
    if (now - this.lastCue < 0.09) return
    this.lastCue = now
    // A shared minor palette keeps the scenes related without repeating a jingle.
    switch (kind) {
      case 'overview':
        this._tone(220, 0, 0.25, 0.2, 'triangle', 1.015)
        this._tone(330, 0.055, 0.22, 0.1)
        break
      case 'checks':
        this._tone(220, 0, 0.25, 0.24, 'triangle', 1.015)
        this._tone(330, 0.055, 0.22, 0.12)
        break
      case 'init':
        this._tone(165, 0, 0.32, 0.24, 'triangle', 1.04)
        this._tone(247, 0.07, 0.32, 0.15)
        this._tone(330, 0.14, 0.35, 0.1)
        break
      case 'update':
        this._tone(330, 0, 0.18, 0.16)
        this._tone(440, 0.055, 0.24, 0.1, 'triangle')
        break
      case 'version':
        this._tone(247, 0, 0.3, 0.17, 'triangle')
        this._tone(370, 0.07, 0.32, 0.1)
        break
      case 'globe':
        this._tone(147, 0, 0.42, 0.21, 'triangle', 1.08)
        this._tone(220, 0.1, 0.38, 0.09)
        break
      case 'map':
        this._tone(196, 0, 0.3, 0.19, 'triangle', 0.98)
        this._tone(294, 0.06, 0.26, 0.1)
        break
      case 'sweep':
        this._tone(587, 0, 0.16, 0.09, 'sine', 1.025)
        this._tone(784, 0.085, 0.22, 0.065, 'sine', 1.015)
        break
      case 'select':
        this._tone(440, 0, 0.15, 0.13)
        this._tone(660, 0.025, 0.13, 0.045)
        break
    }
  }

  pulseMs(value: number | null): void {
    this.pulse((value ?? 90) / this.pitchRange)
  }

  pulse(value: number): void {
    if (!this._ready() || !this.context) return
    const now = this.context.currentTime
    if (now - this.lastPulse < 0.16 || this.voices.size >= 4) return
    this.lastPulse = now
    const n = Number(value)
    const progress = Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0
    const notes = [220, 247, 294, 330, 392, 440]
    const pitch = notes[Math.min(notes.length - 1, Math.floor(progress * notes.length))]
    const accent = ++this.step % this.accentEvery === 0 && this.accentEvery > 0
    this._tone(
      pitch,
      0,
      accent ? 0.24 : 0.14,
      accent ? 0.14 : 0.08,
      accent ? 'triangle' : 'sine',
      0.995,
      this.pulseLevel,
    )
    if (accent) this._tone(pitch * 1.5, 0.035, 0.21, 0.035, 'sine', 1, this.pulseLevel)
  }
}
