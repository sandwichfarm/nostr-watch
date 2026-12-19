// The number and time styles as reactive state for the Svelte islands: a template that formats with these
// re-renders when the visitor switches the style (preferences › numbers / time), with no reload. Plain layers
// (home-live, relay-head, sources-page) read prefs/modes.ts at each paint instead.
import type { NumMode, TimeMode } from '../domain/format.ts'
import { numMode as readNum, timeMode as readTime } from './modes.ts'

const modes = $state({ num: readNum(), time: readTime() })
if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined') {
  new MutationObserver(() => {
    modes.num = readNum()
    modes.time = readTime()
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-numbers', 'data-time'] })
}

export const numMode = (): NumMode => modes.num
export const timeMode = (): TimeMode => modes.time
