// Display and playback settings are local to Live, like each projection's remembered zoom.
// Keep protocol constants, verification limits and measured RTTs out of the controls.
function range(label: string, initial: number, min: number, max: number, step: number, unit: string) {
  return { label, initial, min, max, step, unit }
}

export const watchRanges = {
  sceneMultiplier: range('Scene length', 1, 0.5, 3, 0.1, '×'),
  rotationSpeed: range('Operator and relay speed', 1, 0.5, 3, 0.1, '×'),
  relayDwell: range('Time per relay at 1×', 4.8, 1, 15, 0.1, 's'),
  groupMinimum: range('Minimum per group at 1×', 9.6, 1, 30, 0.1, 's'),
  overviewInterval: range('Return to Overview', 120, 0, 600, 15, 's'),
  overviewMinimum: range('Minimum Overview time', 10, 1, 60, 1, 's'),
  settleSeconds: range('Collect before starting', 2, 0, 10, 0.5, 's'),
  batchSize: range('Relays per sample', 5, 1, 10, 1, ''),
  activityMemory: range('Activity half-life', 30, 5, 120, 5, 's'),
  sensitivity: range('Traffic sensitivity', 1, 0, 3, 0.1, '×'),
  readingMultiplier: range('Reading time per row', 1, 0.5, 3, 0.1, '×'),
  updateBonus: range('Relay Updates', 1, 0, 3, 0.1, '×'),
  initBonus: range('New Relays', 1, 0, 3, 0.1, '×'),
  versionBonus: range('New Versions', 1, 0, 3, 0.1, '×'),
  traceMin: range('Shortest run', 2, 1, 20, 1, 'scenes'),
  traceMax: range('Longest run', 6, 1, 20, 1, 'scenes'),
  projectileSpeed: range('Projectile speed', 1, 0.2, 3, 0.1, '×'),
  fibreFade: range('Fibre afterglow', 1.2, 0, 4, 0.1, 's'),
  fibreRest: range('Pause between pulses', 0.6, 0, 5, 0.1, 's'),
  fibreFallback: range('Missing RTT fallback', 2.4, 0.1, 6, 0.1, 's'),
  globeSpin: range('Globe rotation', 1, 0, 4, 0.1, '×'),
  orbitSpeed: range('Satellite speed', 1, 0, 4, 0.1, '×'),
  cameraSpeed: range('Camera speed', 1, 0.2, 3, 0.1, '×'),
  zoomStep: range('Zoom step', 0.1, 0.05, 0.4, 0.05, '×'),
  starLimit: range('Shooting star queue', 20, 0, 50, 1, ''),
  starSpeed: range('Star speed', 1, 0.2, 3, 0.1, '×'),
  starLength: range('Trail length', 1, 0.2, 2, 0.1, '×'),
  starSpacing: range('Time between stars', 0.52, 0.1, 3, 0.02, 's'),
  volume: range('Volume', 55, 0, 100, 1, '%'),
  cueLevel: range('Scene and control sounds', 100, 0, 100, 1, '%'),
  pulseLevel: range('Relay tones', 100, 0, 100, 1, '%'),
  accentEvery: range('Accent interval', 7, 0, 24, 1, 'tones'),
  pitchRange: range('RTT at highest note', 800, 100, 3000, 50, 'ms'),
  lookbackMinutes: range('Report history', 5, 1, 30, 1, 'min'),
  responseSeconds: range('Response timeout', 8, 3, 30, 1, 's'),
  retrySeconds: range('Retry delay', 15, 5, 120, 5, 's'),
  zapAmount: range('Starting zap amount', 100, 1, 10000, 1, 'sats'),
}
export type RangeKey = keyof typeof watchRanges
export type WatchPreferences = Record<RangeKey, number> & {
  showReactions: boolean
  customEmoji: boolean
  projection: 'auto' | 'globe' | 'map'
  traces: 'auto' | 'projectile' | 'fibre'
}

const keys = Object.keys(watchRanges) as RangeKey[]
export const watchDefaults: WatchPreferences = {
  ...(Object.fromEntries(keys.map((key) => [key, watchRanges[key].initial])) as Record<RangeKey, number>),
  projection: 'auto',
  showReactions: true,
  customEmoji: true,
  traces: 'auto',
}

export function bounded(key: RangeKey, value: unknown): number {
  const { initial, min, max, step } = watchRanges[key]
  if (typeof value !== 'number' || !Number.isFinite(value)) return initial
  const steps = Math.round((Math.min(max, Math.max(min, value)) - min) / step)
  return Number((min + steps * step).toFixed(2))
}

export const watchBatchSize = (value: number) => bounded('batchSize', value)
export const watchPrefsKey = 'nostr.watch.live.preferences.v1'

export function readWatchPreferences(): WatchPreferences {
  const result = { ...watchDefaults }
  try {
    const raw = JSON.parse(localStorage.getItem(watchPrefsKey) ?? 'null')
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result
    for (const key of keys) result[key] = bounded(key, raw[key])
    if (typeof raw.showReactions === 'boolean') result.showReactions = raw.showReactions
    if (typeof raw.customEmoji === 'boolean') result.customEmoji = raw.customEmoji
    if (raw.projection === 'globe' || raw.projection === 'map') result.projection = raw.projection
    if (raw.traces === 'fibre' || raw.traces === 'projectile') result.traces = raw.traces
    result.traceMax = Math.max(result.traceMin, result.traceMax)
  } catch {
    // Invalid or unavailable storage should never prevent playback.
  }
  return result
}

export function saveWatchPreferences(value: WatchPreferences) {
  try {
    localStorage.setItem(watchPrefsKey, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

export function traceRun({ traceMin, traceMax }: WatchPreferences) {
  return traceMin + Math.floor(Math.random() * (traceMax - traceMin + 1))
}

export function displaySetting(key: RangeKey, value: number) {
  if (!value && (key === 'overviewInterval' || key === 'accentEvery' || key === 'starLimit')) return 'Off'
  if (key === 'overviewInterval' && value >= 60)
    return Math.floor(value / 60) + ' min' + (value % 60 ? ' ' + (value % 60) + ' s' : '')
  const unit = watchRanges[key].unit
  if (unit === '×' || unit === '%') return value + unit
  if (!unit) return String(value)
  return value + ' ' + (value === 1 ? unit.replace(/^(scene|tone|sat)s$/, '$1') : unit)
}
