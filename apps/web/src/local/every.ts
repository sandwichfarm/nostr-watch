/** How often a relay is checked again, in minutes. The preference stores the number; visitors type "90m" or "1d 12h". */
export const EVERY = { min: 10, max: 30 * 1440, default: 1440 } as const
export const EVERY_PRESETS = [60, 240, 720, 1440] as const

const UNITS: Record<string, number> = { m: 1, h: 60, d: 1440, w: 10080 }
const PART = /(\d+(?:\.\d+)?)\s*(minutes?|mins?|m|hours?|hrs?|hr|h|days?|d|weeks?|w)(?![a-z])/g

/** Whole minutes within the bounds, or null. A bare number is ambiguous, so it needs a unit. */
export function parseEvery(text: string): number | null {
  const input = text.trim().toLowerCase()
  if (!input || input.replace(PART, '').replace(/[\s,]+/g, '')) return null
  let total = 0
  for (const [, n, unit] of input.matchAll(PART)) total += Number(n) * UNITS[unit![0]!]!
  const minutes = Math.round(total)
  return minutes >= EVERY.min && minutes <= EVERY.max ? minutes : null
}

/** The shortest exact form: 1440 → "24h", 4320 → "3d", 90 → "1h 30m". */
export function formatEvery(minutes: number): string {
  if (minutes > 1440 && minutes % 1440 === 0) return `${minutes / 1440}d`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return [h && `${h}h`, m && `${m}m`].filter(Boolean).join(' ')
}
