const UNITS = [
  { seconds: 31_536_000, name: 'year' },
  { seconds: 2_592_000, name: 'month' },
  { seconds: 86_400, name: 'day' },
  { seconds: 3_600, name: 'hour' },
  { seconds: 60, name: 'minute' },
  { seconds: 1, name: 'second' },
] as const

/** Format a report's age from Unix seconds, clamping clock skew to "just now". */
export function relativeAge(at: number, now: number): string {
  if (!Number.isFinite(at) || !Number.isFinite(now)) return 'unknown time'
  const elapsed = Math.max(0, Math.floor(now - at))
  if (elapsed === 0) return 'just now'
  const unit = UNITS.find(({ seconds }) => elapsed >= seconds)!
  const amount = Math.floor(elapsed / unit.seconds)
  return `${amount} ${unit.name}${amount === 1 ? '' : 's'} ago`
}

/** Stable absolute UTC tooltip for a Unix-seconds report timestamp. */
export function absoluteUtc(at: number): string {
  if (!Number.isFinite(at)) return 'unknown time'
  return new Date(at * 1000)
    .toISOString()
    .replace('T', ' ')
    .replace(/\.\d{3}Z$/, ' UTC')
}
