import { beforeEach, describe, expect, it } from 'vitest'
import { installPanelTabs } from './panel-tabs.ts'

const $ = (id: string) => document.getElementById(id)!
const key = (el: HTMLElement, k: string) =>
  el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))
/** [selected, tabbable, panel shown, note shown] per tab */
const state = () =>
  ['a', 'b'].map((id) => [
    $(`t-${id}`).getAttribute('aria-selected') === 'true',
    $(`t-${id}`).tabIndex === 0,
    !$(id).hidden,
    !$(`n-${id}`).hidden,
  ])
const on = [true, true, true, true]
const off = [false, false, false, false]

describe('panel tabs', () => {
  beforeEach(() => {
    document.body.innerHTML = `<div data-panel-tabs role="tablist">
      <button role="tab" id="t-a" aria-controls="a" aria-selected="true">a</button>
      <button role="tab" id="t-b" aria-controls="b" aria-selected="false" tabindex="-1">b</button></div>
      <i id="n-a" data-tab-note="a"></i><i id="n-b" data-tab-note="b" hidden></i>
      <div id="a"></div><div id="b" hidden></div>`
    installPanelTabs()
    installPanelTabs() // once, however often a page asks
  })
  it('a click shows that tab’s panel and note', () => {
    expect(state()).toEqual([on, off])
    $('t-b').click()
    expect(state()).toEqual([off, on])
    $('t-a').click()
    expect(state()).toEqual([on, off])
  })
  it('arrows, home and end move and select, wrapping round; other keys do nothing', () => {
    key($('t-a'), 'ArrowRight')
    expect(state()).toEqual([off, on])
    expect(document.activeElement).toBe($('t-b'))
    key($('t-b'), 'ArrowRight')
    expect(state()).toEqual([on, off])
    key($('t-a'), 'ArrowLeft')
    expect(state()).toEqual([off, on])
    key($('t-b'), 'Home')
    expect(state()).toEqual([on, off])
    key($('t-a'), 'End')
    expect(state()).toEqual([off, on])
    key($('t-b'), 'x')
    expect(state()).toEqual([off, on])
  })
})
