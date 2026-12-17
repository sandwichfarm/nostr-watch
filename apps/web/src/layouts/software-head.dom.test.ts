import { describe, expect, it } from 'vitest'
import { installSoftwareHead, onVersionClick, onVersionKey } from './software-head.ts'

const page = () => {
  document.body.innerHTML = `
    <div class="share" data-version-bar aria-controls="dep">
      <span role="button" tabindex="0" aria-pressed="false" data-version-seg="1.1.3"></span>
      <span role="button" tabindex="0" aria-pressed="false" data-version-seg="1.0.4"></span>
      <span role="button" tabindex="0" aria-pressed="false" data-version-seg="older" data-older></span>
    </div>
    <table id="dep"><tbody>
      <tr data-version="1.1.3"></tr><tr data-version="1.0.4"></tr><tr data-version="0.9"></tr>
      <tr data-version="1.1.3"></tr><tr data-version="unknown"></tr>
    </tbody></table>`
  const seg = (i: number) => document.querySelectorAll<HTMLElement>('[data-version-seg]')[i]!
  const shown = () =>
    [...document.querySelectorAll<HTMLTableRowElement>('tbody tr[data-version]')]
      .filter((t) => !t.hidden)
      .map((t) => t.dataset.version)
  return { seg, shown }
}
const click = (el: Element) => onVersionClick({ target: el } as unknown as Event)
const key = (el: Element, k: string) =>
  onVersionKey({ key: k, target: el, preventDefault() {} } as unknown as KeyboardEvent)

describe('software version filter', () => {
  it('a segment filters the deployments to its version; a second click clears it', () => {
    const { seg, shown } = page()
    click(seg(0))
    expect(shown()).toEqual(['1.1.3', '1.1.3'])
    expect(seg(0).getAttribute('aria-pressed')).toBe('true')
    // another segment moves the filter
    click(seg(1))
    expect(shown()).toEqual(['1.0.4'])
    expect(seg(0).getAttribute('aria-pressed')).toBe('false')
    expect(seg(1).getAttribute('aria-pressed')).toBe('true')
    click(seg(1))
    expect(shown()).toHaveLength(5)
    expect(seg(1).getAttribute('aria-pressed')).toBe('false')
  })

  it('says so when no listed row runs the version, and clears that with the filter', () => {
    const { seg, shown } = page()
    const lone = document.createElement('span')
    lone.dataset.versionSeg = '2.0'
    lone.setAttribute('aria-pressed', 'false')
    document.querySelector('[data-version-bar]')!.prepend(lone)
    click(lone)
    expect(shown()).toEqual([])
    const empty = () => document.querySelector<HTMLTableRowElement>('tr[data-version-empty]')!
    expect(empty().hidden).toBe(false)
    expect(empty().textContent).toBe('none of the online deployments listed here run 2.0.')
    expect(empty().querySelector('td')!.colSpan).toBe(1)
    expect(empty().querySelector('td .empty')).not.toBeNull()
    // another version with rows hides it; one more empty match reuses the same row
    click(seg(1))
    expect(empty().hidden).toBe(true)
    click(lone)
    expect(document.querySelectorAll('tr[data-version-empty]')).toHaveLength(1)
    expect(empty().hidden).toBe(false)
    click(lone)
    expect(empty().hidden).toBe(true)
    expect(shown()).toHaveLength(5)
  })

  it('older keeps every version the other segments do not name', () => {
    const { seg, shown } = page()
    click(seg(2))
    expect(shown()).toEqual(['0.9', 'unknown'])
  })

  it('works from the keyboard: Enter and Space toggle, Escape clears', () => {
    const { seg, shown } = page()
    key(seg(0), 'Enter')
    expect(shown()).toEqual(['1.1.3', '1.1.3'])
    key(seg(0), 'Escape')
    expect(shown()).toHaveLength(5)
    key(seg(1), ' ')
    expect(shown()).toEqual(['1.0.4'])
    // Escape on an unpressed segment and other keys do nothing
    key(seg(0), 'Escape')
    key(seg(0), 'a')
    expect(shown()).toEqual(['1.0.4'])
  })

  it('ignores other targets and a bar with no table; installs one listener pair', () => {
    const { seg, shown } = page()
    click(document.body)
    expect(shown()).toHaveLength(5)
    document.getElementById('dep')!.remove()
    click(seg(0))
    expect(seg(0).getAttribute('aria-pressed')).toBe('true')
    const { seg: s2, shown: sh2 } = page()
    installSoftwareHead()
    installSoftwareHead()
    s2(0).dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(sh2()).toEqual(['1.1.3', '1.1.3'])
    s2(1).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(sh2()).toEqual(['1.0.4'])
  })
})
