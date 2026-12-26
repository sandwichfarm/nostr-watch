import { afterEach, describe, expect, it, vi } from 'vitest'
import { openSearch } from './search-open.ts'

const shown = (el: Element, on: boolean) =>
  (el.getClientRects = () => (on ? [{}] : []) as unknown as DOMRectList)

describe('opening the search', () => {
  afterEach(() => (document.body.innerHTML = ''))

  it('focuses the header field where it is shown', () => {
    document.body.innerHTML =
      '<header class="shell-header"><form class="search"><input></form></header><dialog data-palette><input></dialog>'
    const input = document.querySelector<HTMLInputElement>('.search input')!
    shown(input, true)
    openSearch(document)
    expect(document.activeElement).toBe(input)
  })

  it('opens the search dialog where the header folds the field away, once', () => {
    document.body.innerHTML =
      '<header class="shell-header"><form class="search"><input></form></header><dialog data-palette><input></dialog>'
    shown(document.querySelector('.search input')!, false)
    const dialog = document.querySelector('dialog')!
    const show = vi.fn(() => dialog.setAttribute('open', ''))
    dialog.showModal = show
    openSearch(document)
    openSearch(document)
    expect(show).toHaveBeenCalledTimes(1)
    expect(document.activeElement).toBe(dialog.querySelector('input'))
  })

  it('goes to the relays table on a page without either', () => {
    const assign = vi.fn()
    openSearch({ querySelector: () => null, location: { assign } } as unknown as Document)
    expect(assign).toHaveBeenCalledWith('/relays/')
  })
})
