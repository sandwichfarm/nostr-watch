import { ago } from '../../domain/format.ts'
import { localResult, type LocalState } from '../../local/monitor.ts'
import { probeTarget } from '../../local/targets.ts'
import { timeMode } from '../../prefs/modes.svelte.ts'

/** Apply this browser's observation alongside the published monitor rows, using the original counts each time. */
export function applyMeasurements(main: ParentNode, url: string, state: LocalState) {
  const current = localResult(state, url)
  for (const row of main.querySelectorAll<HTMLElement>('[data-local-breakdown]')) {
    row.hidden = !current
    if (!current) continue
    const value = row.dataset.localBreakdown === 'read' ? current.read : current.open
    row.querySelector<HTMLElement>('.bar i')!.style.width =
      Math.min(100, (100 * (value ?? 0)) / Number(row.dataset.scale)) + '%'
    row.querySelector('[data-local-ms]')!.textContent = value === null ? current.outcome : `${value} ms`
    const time = row.querySelector('[data-local-time]')
    if (time) time.textContent = ago(current.at, Date.now(), timeMode())
  }
  const count = main.querySelector<HTMLElement>('[data-local-count]')
  if (!count) return
  const total = main.querySelector<HTMLElement>('[data-local-total]')!
  const indicator = main.querySelector<HTMLElement>('[data-local-indicator]')!
  const checked =
    state.mode === 'lists' ? state.listed.has(probeTarget(url) ?? '') : state.mode !== 'fallback'
  const active = !!current || state.fallback || checked
  count.textContent = String(Number(count.dataset.localCount) + Number(!!current))
  total.textContent = '/' + (Number(total.dataset.localTotal) + Number(active))
  indicator.hidden = !active
  indicator.classList.toggle('on', !!current)
}
