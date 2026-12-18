import { afterEach, describe, expect, it } from 'vitest'
import { applyDisplay, installDisplay, regroup, retime } from './display'
import { numMode, timeMode } from './modes'

const root = document.documentElement
afterEach(() => {
  delete root.dataset.numbers
  delete root.dataset.time
  document.body.replaceChildren()
})

function page(html: string) {
  const main = document.createElement('main')
  // test fixture only: the module under test writes text, never markup
  main.innerHTML = html
  document.body.append(main)
  return main
}

describe('display pass (preferences › numbers, time)', () => {
  it('reads the styles from <html>', () => {
    expect([numMode(), timeMode()]).toEqual(['en', 'relative'])
    root.dataset.numbers = 'dot'
    root.dataset.time = 'utc'
    expect([numMode(), timeMode()]).toEqual(['dot', 'utc'])
    root.dataset.numbers = 'nope'
    expect(numMode()).toBe('en')
  })
  it('regroups the build numbers reversibly, leaving code, decimals and short lists alone', () => {
    const m = page(
      '<p id="a">1,545 relays · 12,403,221 events · 0.045 s · nips 1,11,42</p><code id="c">1,000</code>',
    )
    const a = m.querySelector('#a')!
    expect(regroup(m, 'space')).toBe(1)
    expect(a.textContent).toBe('1\u202f545 relays · 12\u202f403\u202f221 events · 0.045 s · nips 1,11,42')
    expect(m.querySelector('#c')!.textContent).toBe('1,000')
    regroup(m, 'dot')
    expect(a.textContent).toBe('1.545 relays · 12.403.221 events · 0.045 s · nips 1,11,42')
    regroup(m, 'en')
    expect(a.textContent).toBe('1,545 relays · 12,403,221 events · 0.045 s · nips 1,11,42')
    // re-rendered text (an island wrote it) becomes the new source
    a.firstChild!.textContent = '2,000 relays'
    regroup(m, 'dot')
    expect(a.textContent).toBe('2.000 relays')
  })
  it('re-times time[data-ago] in the time style', () => {
    const at = new Date(Date.UTC(2026, 11, 18, 9, 5, 7))
    const m = page(
      `<time data-ago datetime="${at.toISOString()}">3h ago</time><time datetime="x" data-ago>?</time>`,
    )
    const now = at.getTime() + 5 * 60_000
    expect(retime(m, now)).toBe(1)
    expect(m.querySelector('time')!.textContent).toBe('5m ago')
    root.dataset.time = 'utc'
    retime(m, now)
    expect(m.querySelector('time')!.textContent).toBe('09:05:07 utc')
  })
  it('runs at install and again when the style changes', async () => {
    const m = page('<p>1,545 relays</p>')
    const bar = document.createElement('footer')
    bar.className = 'statusbar'
    bar.textContent = '8,000 / 9,000'
    document.body.append(bar)
    root.dataset.numbers = 'dot'
    const off = installDisplay(document)
    expect(m.textContent).toBe('1.545 relays')
    expect(bar.textContent).toBe('8.000 / 9.000')
    expect(installDisplay(document)).toBeTypeOf('function') // once
    root.dataset.numbers = 'en'
    await new Promise((r) => setTimeout(r, 0))
    expect(m.textContent).toBe('1,545 relays')
    off()
    document.body.replaceChildren()
    applyDisplay(document) // no main: the body
  })
})
