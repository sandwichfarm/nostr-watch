// Animation speed (preferences › motion › speed): one duration multiplier for every GSAP timeline the page
// transitions and reveal cascades build (durations, staggers and overlaps alike, as one time scale). The live row
// flash (flash.ts, 1 s) is a separate setting and never scaled; reduced motion and "none" still win.

/** The five presets, fastest to slowest, as duration multipliers (normal is today's timing). */
export const SPEEDS = {
  fastest: 0.5,
  faster: 0.75,
  normal: 1,
  slower: 1.5,
  slowest: 2,
} as const
export type SpeedPreset = keyof typeof SPEEDS
export const SPEED_KEYS = [...(Object.keys(SPEEDS) as SpeedPreset[]), 'custom'] as const
export type Speed = (typeof SPEED_KEYS)[number]

/**
 * The custom value is the base duration in ms: how long one block takes to arrive at normal speed (the card
 * primitive, tokens.ts › PRIM.card, 0.5 s). 500 ms is 1×.
 */
export const BASE_MS = 500
/**
 * Bounds of the custom value. 1 ms is effectively instant. The cap is 1500 ms (3×), not 3000, because of the
 * choreography's own lengths. At 1× the longest enter (home, the relays table) is about 1.6 s and the longest exit
 * about 0.9 s, and the enter starts halfway through the exit, so a navigation takes about 2 s end to end: about 6 s
 * at 3×, and 12 s at 6×. Past 3× the new page has loaded long before it is shown, a reader's next click lands while
 * the old one is still leaving (every navigation interrupts the one in flight), and the ghost's hard cap
 * (TIME.ghostMax, scaled with the speed) would have to keep the leaving page on screen for over 7 s.
 */
export const SPEED_MS = { min: 1, max: 1500, default: BASE_MS } as const

/** Clamp a custom value to its bounds (whole ms); undefined when it isn't a number at all. */
export function clampMs(raw: unknown): number | undefined {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN
  if (!Number.isFinite(n)) return undefined
  return Math.min(SPEED_MS.max, Math.max(SPEED_MS.min, Math.round(n)))
}

/** The duration multiplier of a speed setting (0.5 = twice as fast). Unknown presets are normal. */
export function speedFactor(speed: unknown, customMs?: unknown): number {
  if (speed === 'custom') return (clampMs(customMs) ?? BASE_MS) / BASE_MS
  return typeof speed === 'string' && speed in SPEEDS ? SPEEDS[speed as SpeedPreset] : 1
}

/** GSAP time scale for a multiplier: a timeline twice as long plays at half the rate. */
export const rateOf = (factor: number): number => (factor > 0 && Number.isFinite(factor) ? 1 / factor : 1)

/** Real seconds of a nominal duration at a multiplier (timeouts that must outlast a scaled timeline). */
export const scaled = (seconds: number, factor: number): number =>
  seconds * (factor > 0 && Number.isFinite(factor) ? factor : 1)

/** The multiplier as shown next to the custom value: "1.6×", "0.002×". */
export function factorLabel(factor: number): string {
  const digits = factor >= 1 ? 2 : factor >= 0.1 ? 2 : 3
  return `${Number(factor.toFixed(digits))}×`
}
