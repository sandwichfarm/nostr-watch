import type { WatchPreferences } from './preferences.ts'

type CheckScene = 'checks' | 'sweep'
type Group = { key: string; relays: number }

// Keep the planner and the detail panel in agreement about how many rows will actually play.
export function groupRows(kind: CheckScene, relays: number, sample: number) {
  return kind === 'checks' && relays <= 10 ? relays : Math.min(relays, sample)
}

export function groupDuration(rows: number, settings: WatchPreferences) {
  return Math.max(settings.groupMinimum, rows * settings.relayDwell) / settings.rotationSpeed
}

/** A scene's time budget buys complete turns. Never take a pending group just to estimate its cost. */
export function fitGroups(
  kind: CheckScene,
  available: Group[],
  shown: ReadonlySet<string>,
  seconds: number,
  settings: WatchPreferences,
) {
  const keys: string[] = []
  let used = 0
  for (const { key, relays } of available) {
    if (shown.has(key)) continue
    const cost = groupDuration(groupRows(kind, relays, settings.batchSize), settings)
    // An earlier, larger group might not fit. Try a smaller one before ending the scene.
    if (used + cost > seconds + 1e-6) continue
    keys.push(key)
    used += cost
    if (seconds - used < settings.groupMinimum / settings.rotationSpeed - 1e-6) break
  }
  return { keys, used }
}

/** Progress spans the entire scene, including changes of operator or monitor.
 * Anchor to the current fraction when a new report or a slider changes the remaining plan. */
export class GroupRotation {
  readonly shown = new Set<string>()
  private spent = 0
  private anchor = 0
  private start = 0
  private remaining = Infinity
  private future: string[] = []

  constructor(
    readonly kind: CheckScene,
    private budget: number,
  ) {}

  progress(elapsed: number) {
    return Math.min(1, this.anchor + ((1 - this.anchor) * Math.max(0, elapsed - this.start)) / this.remaining)
  }

  resize(scale: number) {
    this.budget *= scale
  }

  plan(
    available: Group[],
    duration: number,
    elapsed: number,
    settings: WatchPreferences,
    progress = this.progress(elapsed),
  ) {
    const next = fitGroups(this.kind, available, this.shown, this.budget - this.spent - duration, settings)
    this.anchor = progress
    this.start = elapsed
    this.remaining = Math.max(0.001, duration - elapsed + next.used)
    this.future = next.keys
    return [
      ...this.shown,
      ...next.keys,
      ...available.filter((g) => !this.shown.has(g.key) && !next.keys.includes(g.key)).map((g) => g.key),
    ]
  }

  finish(duration: number) {
    this.spent += duration
    this.anchor = this.progress(duration)
    this.start = 0
    this.remaining = Infinity
    return this.future[0]
  }
}
