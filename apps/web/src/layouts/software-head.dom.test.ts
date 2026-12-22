import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SoftwareScope } from '../domain/software-view.ts'
import { installSoftwareHead, markStuck, onVersionClick, onVersionKey } from './software-head.ts'

const scope = (over: Partial<SoftwareScope>): SoftwareScope => ({
  shown: '5 relays',
  vitals: ['5', '80', '100', '3', '2'],
  of: '',
  located: '3 of 5 located',
  hosting: [
    ['Hetzner', 100, '3'],
    ['OVH', 66.7, '2'],
  ],
  cc: [['de', 100, '5']],
  href: '/relays/?f=all',
  listed: '4 online',
  ...over,
})
const SCOPES = [
  scope({}),
  scope({
    shown: '2 of 5 relays',
    vitals: ['2', '100', '90', '1', '1'],
    of: ' of 5',
    located: '',
    hosting: [['OVH', 100, '2']],
    href: '/relays/?f=113',
    listed: '2 online',
  }),
  scope({ shown: '1 of 5 relays', vitals: ['1', '0', '—', '1', '0'], cc: [], listed: '0 online' }),
  scope({ shown: '2 of 5 relays' }),
]
const bars = (n: number) =>
  '<div class="hbar"><span class="lbl"></span><div class="fill"></div><span class="num"></span></div>'.repeat(
    n,
  )

// three segments: 1.1.3 (rows, one of them extra), 1.0.4 (no row, no place) and older
const page = (scopes = JSON.stringify(SCOPES)) => {
  document.body.innerHTML = `<header class="shell-header"></header><main>
    <div data-version-dock><div data-version-bar data-place-segments="002">
      <span data-version-fill="0"></span><span data-version-fill="1"></span><span data-version-fill="2"></span>
      <button aria-pressed="false" data-version-seg="1.1.3"><i></i></button>
      <button aria-pressed="false" data-version-seg="1.0.4"></button>
      <button aria-pressed="false" data-version-seg="older"></button>
      <button data-version-clear disabled></button><span data-scope="shown"></span>
    </div></div>
    ${'<b data-scope="vital"></b>'.repeat(5)}<i data-scope="of"></i><i data-scope="located"></i>
    <div data-slot-mount="software-places" data-places="1,1,o,wss://a 2,2,o,wss://b 3,3,x,wss://c"></div>
    <p data-scope="unlocated" hidden></p>
    <div data-scope="hosting">${bars(2)}</div><div data-scope="cc">${bars(1)}</div>
    <i data-scope="listed"></i><a data-scope="href" href="/relays/?f=all"></a>
    <table id="sw-deployments"><thead><tr><th></th><th></th></tr></thead><tbody>
      <tr data-segment="0" data-version="1.1.3"></tr><tr data-segment="2" data-version="0.9"></tr>
      <tr data-segment="2" data-version="unknown"></tr><tr data-segment="0" data-extra hidden data-version="1.1.3"></tr>
    </tbody></table></main>`
  document.querySelector<HTMLElement>('[data-version-bar]')!.dataset.scopes = scopes
}
const $ = <T extends HTMLElement>(q: string) => document.querySelector<T>(q)!
const seg = (i: number) => document.querySelectorAll<HTMLElement>('[data-version-seg]')[i]!
const texts = (name: string) =>
  [...document.querySelectorAll(`[data-scope="${name}"]`)].map((e) => e.textContent)
const shown = () =>
  [...document.querySelectorAll<HTMLTableRowElement>('tbody tr[data-version]')]
    .filter((t) => !t.hidden)
    .map((t) => t.dataset.version)
const slot = () => $('[data-slot-mount]')
const click = (el: Element) => onVersionClick({ target: el } as unknown as Event)
const key = (el: Element, k: string) => onVersionKey({ key: k, target: el } as unknown as KeyboardEvent)

describe('software version scope', () => {
  beforeEach(() => page())

  it('a version scopes the stats, bars, link and rows; the same version again shows all', () => {
    click(seg(0).querySelector('i')!)
    expect(seg(0).getAttribute('aria-pressed')).toBe('true')
    expect($('[data-version-bar]').hasAttribute('data-picked')).toBe(true)
    expect($('[data-version-fill="0"]').hasAttribute('data-on')).toBe(true)
    expect(texts('vital')).toEqual(['2', '100', '90', '1', '1'])
    expect([texts('shown'), texts('of'), texts('located'), texts('listed')].flat()).toEqual([
      '2 of 5 relays',
      ' of 5',
      '',
      '2 online',
    ])
    expect($('[data-scope="href"]').getAttribute('href')).toBe('/relays/?f=113')
    // its extra row shows too
    expect(shown()).toEqual(['1.1.3', '1.1.3'])
    expect($('#sw-deployments').getAttribute('aria-rowcount')).toBe('2')

    click(seg(0))
    expect(seg(0).getAttribute('aria-pressed')).toBe('false')
    expect(texts('vital')).toEqual(SCOPES[0]!.vitals)
    expect($('[data-scope="href"]').getAttribute('href')).toBe('/relays/?f=all')
    expect(shown()).toEqual(['1.1.3', '0.9', 'unknown'])
  })

  it('redraws the bars in their rows and blanks the spare ones', () => {
    const rows = () => [...document.querySelectorAll<HTMLElement>('[data-scope="hosting"] .hbar')]
    click(seg(0))
    expect(rows().map((r) => r.querySelector('.lbl')!.textContent)).toEqual(['OVH', ''])
    expect(rows()[0]!.querySelector<HTMLElement>('.fill')!.style.width).toBe('100%')
    expect(rows().map((r) => r.hasAttribute('data-spare'))).toEqual([false, true])
    click(seg(0))
    expect(rows().map((r) => r.querySelector('.num')!.textContent)).toEqual(['3', '2'])
    expect(rows().some((r) => r.hasAttribute('data-spare'))).toBe(false)
  })

  it('gives the map the places of the version, and says when it has none', () => {
    const moved = vi.fn()
    document.addEventListener('nw:places', moved)
    const all = slot().dataset.places
    click(seg(0))
    expect(slot().dataset.places).toBe('1,1,o,wss://a 2,2,o,wss://b')
    expect(moved).toHaveBeenCalledTimes(1)
    click(seg(1)) // no place: the map keeps what it has, covered by the note
    expect($('[data-scope="unlocated"]').hidden).toBe(false)
    expect(moved).toHaveBeenCalledTimes(1)
    click(seg(1))
    expect($('[data-scope="unlocated"]').hidden).toBe(true)
    expect(slot().dataset.places).toBe(all)
    document.removeEventListener('nw:places', moved)
  })

  it('says so when none of the relays is online, and reuses that row', () => {
    const empty = () => $<HTMLTableRowElement>('tr[data-version-empty]')
    click(seg(1))
    expect(shown()).toEqual([])
    expect(empty().textContent).toBe('none of the relays running 1.0.4 is online.')
    expect(empty().querySelector('td')!.colSpan).toBe(2)
    click(seg(2))
    expect(empty().hidden).toBe(true)
    expect(shown()).toEqual(['0.9', 'unknown'])
    click(seg(1))
    expect(document.querySelectorAll('tr[data-version-empty]')).toHaveLength(1)
    expect(empty().hidden).toBe(false)
  })

  it('works from the bar, "all versions" and Escape; focus stays on the version', () => {
    const clear = $<HTMLButtonElement>('[data-version-clear]')
    click($('[data-version-fill="2"]'))
    expect(seg(2).getAttribute('aria-pressed')).toBe('true')
    expect(clear.disabled).toBe(false)
    clear.focus()
    click(clear)
    expect(clear.disabled).toBe(true)
    expect(document.activeElement).toBe(seg(2))
    expect(shown()).toHaveLength(3)
    click(seg(0))
    key(seg(0), 'a')
    expect(shown()).toEqual(['1.1.3', '1.1.3'])
    key(seg(0), 'Escape')
    expect(shown()).toHaveLength(3)
    key(seg(0), 'Escape')
    key(document.body, 'Escape')
    click(document.body)
    expect(shown()).toHaveLength(3)
  })

  it('still filters the rows when the scopes cannot be read, and needs no table or map', () => {
    page('{')
    click(seg(0))
    expect(shown()).toEqual(['1.1.3', '1.1.3'])
    $('#sw-deployments').remove()
    slot().remove()
    click(seg(1))
    expect(seg(1).getAttribute('aria-pressed')).toBe('true')
  })

  it('marks the bar while it is under the header', () => {
    const at = (top: number) =>
      vi.spyOn($('[data-version-dock]'), 'getBoundingClientRect').mockReturnValue({ top } as DOMRect)
    vi.spyOn($('.shell-header'), 'getBoundingClientRect').mockReturnValue({ bottom: 40 } as DOMRect)
    at(200)
    markStuck()
    expect($('[data-version-dock]').hasAttribute('data-stuck')).toBe(false)
    at(40)
    markStuck()
    expect($('[data-version-dock]').hasAttribute('data-stuck')).toBe(true)
    document.body.innerHTML = ''
    markStuck()
  })

  it('installs one set of listeners', () => {
    installSoftwareHead()
    installSoftwareHead()
    seg(0).dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(shown()).toEqual(['1.1.3', '1.1.3'])
    seg(0).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(shown()).toHaveLength(3)
  })
})
