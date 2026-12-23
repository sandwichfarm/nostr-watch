import { watchDefaults, type WatchPreferences } from './preferences.ts'
import type { Kind } from './scene.ts'

// Extra reading time for a single rare report before applying the viewer's multipliers.
const bonus: Record<Kind, number> = { checks: 0, sweep: 0, update: 5, init: 6, version: 10 }

export function sceneSeconds(
  kind: Kind,
  rows: number,
  waiting: number,
  recent: number,
  settings: WatchPreferences,
) {
  const quiet = 1 / (1 + (recent * settings.sensitivity) / 40)
  const sightings = Math.max(1, waiting + (kind === 'version' ? 1 : rows))
  const weight = kind === 'checks' || kind === 'sweep' ? 1 : settings[`${kind}Bonus` as const]
  const extra = weight * bonus[kind] * (0.7 + 0.3 / Math.sqrt(sightings))
  // The same adaptive baseline applies to all five scenes. A check scene can
  // fit roughly three to five short groups, while a rare announcement gets extra time.
  const reading = 27 + 21 * quiet + Math.min(rows, 5) * 0.5 * settings.readingMultiplier
  return settings.sceneMultiplier * Math.max(rows * 1.2 * settings.readingMultiplier, reading + extra)
}

export class ScenePacing {
  private reports = 0
  private last = 0
  constructor(private settings: WatchPreferences = watchDefaults) {}

  // Count each incoming report once, even though a check feeds two scenes.
  private recent(now: number) {
    return this.reports * 0.5 ** ((now - this.last) / (this.settings.activityMemory * 1000))
  }

  configure(settings: WatchPreferences, now = performance.now()) {
    if (this.settings.activityMemory !== settings.activityMemory) {
      this.reports = this.recent(now)
      this.last = now
    }
    this.settings = settings
  }

  record(now = performance.now()) {
    this.reports = this.recent(now) + 1
    this.last = now
  }

  /** Choose a duration on entry so a new burst never skips a row or jumps the progress bar. */
  seconds(kind: Kind, rows: number, waiting: number, now = performance.now()) {
    return sceneSeconds(kind, rows, waiting, this.recent(now), this.settings)
  }
}
