import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_SELECTED, installRelayDt, onClick, onKey, sortBy } from './relay-dt'

const row = (url: string, open: number | string, host: string) =>
  `<tr data-url="${url}" tabindex="-1" aria-rowindex="0">
    <td class="chk"><input type="checkbox" /></td>
    <td data-col="host" data-v="${host}"><a class="host-link" href="/relays/${host}/">${host}</a></td>
    <td data-col="open" data-v="${open}">${open}</td>
  </tr>`

function table(n = 3) {
  const rows = [row('wss://b/', 200, 'b'), row('wss://a/', 100, 'a'), row('wss://c/', 300, 'C')].slice(0, n)
  document.body.innerHTML = `<div data-relay-dt><table class="dt"><thead><tr>
    <th class="chk"></th><th data-col="host" tabindex="0">relay</th>
    <th data-col="open" tabindex="0" aria-sort="ascending">open<span class="arr">↑</span></th>
  </tr></thead><tbody>${rows.join('')}</tbody></table></div>`
}
const urls = () => [...document.querySelectorAll('tbody tr')].map((t) => (t as HTMLElement).dataset.url)
const th = (col: string) => document.querySelector<HTMLTableCellElement>(`th[data-col="${col}"]`)!

describe('relay-dt', () => {
  beforeEach(() => {
    table()
    installRelayDt()
    installRelayDt()
  })

  it('sorts by a header, numbers as numbers and text as text, and reverses on a second click', () => {
    th('open').click() // was ascending: now descending
    expect(th('open').getAttribute('aria-sort')).toBe('descending')
    expect(th('open').querySelector('.arr')!.textContent).toBe('↓')
    expect(urls()).toEqual(['wss://c/', 'wss://b/', 'wss://a/'])
    th('host').click()
    expect(th('open').hasAttribute('aria-sort')).toBe(false)
    expect(th('open').querySelector('.arr')).toBeNull()
    expect(th('host').getAttribute('aria-sort')).toBe('ascending')
    expect(urls()).toEqual(['wss://a/', 'wss://b/', 'wss://c/'])
    expect(document.querySelector('tbody tr')!.getAttribute('aria-rowindex')).toBe('2')
    th('host').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(urls()).toEqual(['wss://c/', 'wss://b/', 'wss://a/'])
  })

  it('ignores a header outside a table', () => {
    const lone = document.createElement('th')
    lone.dataset.col = 'open'
    expect(() => sortBy(lone)).not.toThrow()
  })

  it('opens a row through its link, but not from the checkbox or the link itself', () => {
    const go = vi.fn((e: Event) => e.preventDefault())
    document.querySelectorAll('a.host-link').forEach((a) => a.addEventListener('click', go))
    const tr = document.querySelector<HTMLTableRowElement>('tbody tr')!
    tr.querySelector<HTMLTableCellElement>('td[data-col="open"]')!.click()
    expect(go).toHaveBeenCalledTimes(1)
    tr.querySelector('a')!.click() // the link's own click, once
    expect(go).toHaveBeenCalledTimes(2)
    tr.focus()
    tr.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(go).toHaveBeenCalledTimes(3)
    onClick(new Event('click')) // no target
  })

  it('moves between rows with j/k and the arrows, and ticks with x, at most four', () => {
    const rows = [...document.querySelectorAll<HTMLTableRowElement>('tbody tr')]
    rows[0]!.focus()
    rows[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true }))
    expect(document.activeElement).toBe(rows[1])
    rows[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
    expect(document.activeElement).toBe(rows[0])
    // a row a filter hides is skipped
    rows[1]!.hidden = true
    rows[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    expect(document.activeElement).toBe(rows[2])
    rows[2]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true }))
    expect(document.activeElement).toBe(rows[0])
    rows[1]!.hidden = false
    rows[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true }))
    expect(rows[0]!.classList.contains('selected')).toBe(true)
    rows[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'q', bubbles: true }))
    // a key from inside the row (its checkbox) is not a row key
    onKey(new KeyboardEvent('keydown', { key: 'j' }))

    document.querySelector('tbody')!.innerHTML = Array.from({ length: MAX_SELECTED + 1 }, (_, i) =>
      row(`wss://r${i}/`, i, `r${i}`),
    ).join('')
    const boxes = [...document.querySelectorAll<HTMLInputElement>('tbody input')]
    boxes.forEach((b) => b.click())
    expect(boxes.filter((b) => b.checked)).toHaveLength(MAX_SELECTED)
    expect(document.querySelectorAll('tr.selected')).toHaveLength(MAX_SELECTED)
    boxes[0]!.click()
    expect(boxes[0]!.closest('tr')!.classList.contains('selected')).toBe(false)
  })
})
