import { beforeEach, describe, expect, it } from 'vitest'
import { prefs, type PrefKey } from '../prefs/index.ts'
import { installAgreement } from './monitor-agreement.ts'

const keys = [
  'monitors.agreement',
  'monitors.agreementWeigh',
  'monitors.agreementConsensus',
  'monitors.agreementRtt',
  'monitors.agreementOpen',
] as PrefKey[]

describe('monitor agreement panel', () => {
  beforeEach(() => {
    for (const k of keys) prefs().reset(k)
    document.body.innerHTML = `
      <h1>alpha</h1>
      <span data-agreement-score>x</span>
      <button data-agree-toggle aria-expanded="false"></button>
      <section id="agreement" data-agreement
        data-tallies='{"owner":[10,10,10],"nips":[1,4,1],"ip":[0,10,0]}'
        data-peers='[{"name":"beta","tallies":{"owner":[10,10,10],"nips":[4,4,4]}}]'>
        <p data-agree-lead></p>
        <button data-agree-set="monitors.agreementWeigh" data-value="fact"></button>
        <button data-agree-set="monitors.agreementWeigh" data-value="weakest"></button>
        <div data-agree-body></div>
      </section>`
    installAgreement(document)
  })
  const score = () => document.querySelector('[data-agreement-score]')!.textContent
  const q = (s: string) => document.querySelector<HTMLElement>(s)!

  it('paints the score, a strip per fact that differs and chips for the rest', () => {
    expect(score()).toBe('0.63')
    expect([...document.querySelectorAll('.agree-row .agree-fact')].map((b) => b.textContent)).toEqual([
      'nips',
      'ip address',
    ])
    expect(q('.agree-row .agree-strip').getAttribute('aria-label')).toBe(
      'nips: 25% for alpha, the other monitors 100% to 100%',
    )
    expect(q('[data-agree-fact="owner"]').closest('.agree-chips')).not.toBeNull()
    expect(q('[data-agree-set][data-value="fact"]').getAttribute('aria-pressed')).toBe('true')
  })
  it('the details button, the settings and the facts change the preferences, and the panel follows', () => {
    q('[data-agree-toggle]').click()
    expect(prefs().get('monitors.agreementOpen' as PrefKey)).toBe(true)
    expect(q('[data-agree-toggle]').getAttribute('aria-expanded')).toBe('true')
    expect(document.documentElement.hasAttribute('data-agree-open')).toBe(true)
    q('[data-agree-set][data-value="weakest"]').click()
    expect(score()).toBe('0.25')
    q('[data-agree-fact="nips"]').click()
    expect(prefs().get('monitors.agreement' as PrefKey)).not.toContain('nips')
    expect(score()).toBe('1.00')
    expect(q('[data-agree-fact="nips"]').getAttribute('aria-pressed')).toBe('false')
  })
})
