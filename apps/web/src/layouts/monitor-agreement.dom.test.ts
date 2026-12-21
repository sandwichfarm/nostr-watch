import { beforeEach, describe, expect, it } from 'vitest'
import { prefs, type PrefKey } from '../prefs/index.ts'
import { DEFAULT_FACTS } from '../domain/agreement.ts'
import { installAgreement } from './monitor-agreement.ts'

const KEY = 'monitors.agreement' as PrefKey

describe('monitor agreement', () => {
  beforeEach(() => {
    prefs().reset(KEY)
    document.body.innerHTML = `
      <span data-agreement-score>x</span>
      <section data-agreement data-tallies='{"open":[1,4],"owner":[10,10],"ip":[0,10]}'>
        <div data-fact="open"><button data-fact-toggle="open"></button></div>
        <div data-fact="owner"><button data-fact-toggle="owner"></button></div>
        <div data-fact="ip"><button data-fact-toggle="ip"></button></div>
      </section>`
    installAgreement(document)
  })
  const score = () => document.querySelector('[data-agreement-score]')!.textContent
  const toggle = (k: string) => document.querySelector<HTMLElement>(`[data-fact-toggle="${k}"]`)!

  it('paints the score of the chosen facts and their switches', () => {
    expect(prefs().get(KEY)).toEqual(DEFAULT_FACTS)
    expect(score()).toBe('0.63')
    expect(toggle('ip').getAttribute('aria-checked')).toBe('false')
    expect(toggle('owner').getAttribute('aria-checked')).toBe('true')
  })
  it('a switch changes the preference, and the score follows it', () => {
    toggle('open').click()
    expect(prefs().get(KEY)).not.toContain('open')
    expect(score()).toBe('1.00')
    expect(toggle('open').closest('[data-fact]')!.classList.contains('off')).toBe(true)
    toggle('ip').click()
    expect(score()).toBe('0.50')
    prefs().set(KEY, [])
    expect(score()).toBe('—')
  })
})
