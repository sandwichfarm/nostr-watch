import { describe, expect, it } from 'vitest'
import { installMonitorsInUse, paintMonitorsInUse } from './monitors-in-use'
import { prefs } from '../../prefs/index'

const a = 'a'.repeat(64)
const b = 'b'.repeat(64)
const c = 'c'.repeat(64)
const seg = () => {
  document.body.innerHTML = `<span data-mon-seg data-monitors="${a},${b}" data-monitor-fill="2:" data-mon-active="${a.slice(0, 8)},${c.slice(0, 8)}"><i class="dot live"></i><span data-mon-n>9/9</span> mon</span>`
  return document.querySelector<HTMLElement>('[data-mon-seg]')!
}

describe('status bar: monitors in use', () => {
  it('counts the defaults until the visitor chooses, then their choice (on schedule / in use)', () => {
    const el = seg()
    const values: Record<string, unknown> = { 'monitors.selected': [], 'monitors.minActive': 3 }
    paintMonitorsInUse(el, (k) => values[k])
    expect(el.querySelector('[data-mon-n]')!.textContent).toBe('1/2')
    expect(el.querySelector('.dot')!.classList.contains('half')).toBe(true)
    values['monitors.selected'] = [a, b, c]
    paintMonitorsInUse(el, (k) => values[k])
    expect(el.querySelector('[data-mon-n]')!.textContent).toBe('2/3')
    expect(el.title).toBe('monitors in use: 3, 2 on schedule')
    values['monitors.selected'] = [a]
    paintMonitorsInUse(el, (k) => values[k])
    expect(el.querySelector('[data-mon-n]')!.textContent).toBe('1/1')
    expect(el.querySelector('.dot')!.classList.contains('live')).toBe(true)
  })
  it('repaints when the choice changes in the preferences store', () => {
    localStorage.clear()
    const el = seg()
    installMonitorsInUse(document)
    expect(el.querySelector('[data-mon-n]')!.textContent).toBe('1/2')
    prefs().set('monitors.selected', [a, b, c])
    expect(el.querySelector('[data-mon-n]')!.textContent).toBe('2/3')
    prefs().set('monitors.selected', [])
  })
})
