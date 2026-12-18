// The loading graphic's settings (preferences › motion), kept apart from the gate so the preference registry can
// import them without pulling the loader onto any page's module graph.
export const LOADER_STYLES = ['hairlines', 'fluid', 'minimal'] as const
export type LoaderStyle = (typeof LOADER_STYLES)[number]
export const LOADER_INTENSITIES = ['low', 'medium', 'high'] as const
export type LoaderIntensity = (typeof LOADER_INTENSITIES)[number]
/** the scenes' alpha multiplier: every level stays in the muted range (texture, not noise) */
export const INTENSITY: Record<LoaderIntensity, number> = { low: 0.6, medium: 0.8, high: 1 }
/** ms a late navigation waits before the loader shows: long enough that a fast one never flashes it */
export const LOADER_DELAY = { min: 0, max: 1000, step: 50, default: 200 } as const

export type LoaderConfig = {
  enabled: boolean
  style: LoaderStyle
  intensity: LoaderIntensity
  /** ms a navigation may wait before the loader is mounted */
  delayMs: number
}
