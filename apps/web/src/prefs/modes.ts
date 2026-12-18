// The visitor's number and time styles as the head script and prefs/apply.ts set them on <html>
// (data-numbers, data-time), for the formatters in domain/format.ts, which take them as parameters.
import type { NumMode, TimeMode } from '../domain/format.ts'

const root = (k: string): string | undefined =>
  typeof document === 'undefined' ? undefined : document.documentElement.dataset[k]

export const numMode = (): NumMode => {
  const v = root('numbers')
  return v === 'space' || v === 'dot' ? v : 'en'
}
export const timeMode = (): TimeMode => {
  const v = root('time')
  return v === 'absolute' || v === 'utc' ? v : 'relative'
}
