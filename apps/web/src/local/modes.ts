/** Off disables supplemental checks. The fourth source can still offer a fallback. */
export const PROBE_MODES = ['fallback', 'exhaustive', 'passive', 'opportunistic', 'lists'] as const
export type Mode = (typeof PROBE_MODES)[number]
export const modeLabel = (mode: Mode) => (mode === 'fallback' ? 'off' : mode)
