import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import type { SearchData } from '../../search/data.ts'
import { installSearch, loadSearch, resetSearch } from './install.ts'

const pk = (c: string) => c.repeat(64)
const np = (c: string) => `npub1${c.repeat(58)}`
const data: SearchData = {
  v: 1,
  operators: [[pk('a'), np('a'), 'alice', 'alice@example.com']],
  software: [
    ['strfry', 'strfry'],
    ['haven', 'haven'],
  ],
  relays: [
    ['wss://one.example.com/', 'One', 0, 0, 'DE', 0, [1, 42]],
    ['wss://two.example.com/', null, 0, 0, 'US', 1, [1]],
    ['wss://haven.example.org/', null, 1, -1, null, 2, []],
  ],
}
const served = (body: unknown, ok = true) =>
  vi.fn(async () => ({ ok, status: ok ? 200 : 500, json: async () => body })) as unknown as typeof fetch
const settle = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0))
  flushSync()
}
const key = (el: Element, k: string) => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })
  el.dispatchEvent(e)
  flushSync()
  return e
}

function page() {
  document.body.innerHTML = `
    <header class="shell-header"><form class="search" action="/relays/">
      <input type="search" name="q"><div data-search-results></div>
    </form></header>
    <dialog data-palette><form method="dialog">
      <input type="search" name="q"><div data-search-results></div>
    </form></dialog>`
  const input = document.querySelector<HTMLInputElement>('.shell-header input')!
  const type = async (text: string) => {
    input.focus()
    input.value = text
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
  }
  const rows = () => [...document.querySelectorAll<HTMLElement>('.shell-header [role="option"]')]
  const active = () => document.getElementById(input.getAttribute('aria-activedescendant') ?? '')
  return { input, type, rows, active }
}

describe('header search', () => {
  beforeEach(() => resetSearch())
  afterEach(() => (document.body.innerHTML = ''))

  it('wires each search field once and fetches nothing until one is used', () => {
    page()
    const load = served(data)
    expect(installSearch(document, load)).toBe(2)
    expect(installSearch(document, load)).toBe(0)
    flushSync()
    expect(load).not.toHaveBeenCalled()
    expect(document.querySelector('[role="listbox"]')).toBeNull()
  })

  it('focus shows what can be typed; picking a modifier writes it', async () => {
    const p = page()
    installSearch(document, served(data))
    await p.type('')
    expect(p.input.getAttribute('role')).toBe('combobox')
    expect(p.input.getAttribute('aria-expanded')).toBe('true')
    expect(p.rows().map((r) => r.querySelector('code')!.textContent)).toEqual([
      'relays:',
      'operators:',
      'software:',
      'nips:',
      'country:',
    ])
    key(p.input, 'ArrowDown')
    key(p.input, 'Enter')
    expect(p.input.value).toBe('operators: ')
    expect(document.activeElement).toBe(p.input)
  })

  it('lists typed rows in groups, each row marked with its kind', async () => {
    const p = page()
    const load = served(data)
    installSearch(document, load)
    await p.type('strfry')
    expect(load).toHaveBeenCalledTimes(1)
    expect(load).toHaveBeenCalledWith('/search.json')
    const heads = [...document.querySelectorAll('.shell-header .sr-head')].map((h) => h.textContent?.trim())
    expect(heads).toEqual(['software', 'relays running strfry 2'])
    expect(p.rows().map((r) => [r.dataset.kind, r.getAttribute('href')])).toEqual([
      ['software', '/software/strfry/'],
      ['relay', '/relays/wss/one.example.com/'],
      ['relay', '/relays/wss/two.example.com/'],
    ])
    for (const r of p.rows()) {
      expect(r.querySelector('.sr-kind')!.textContent).toBe(r.dataset.kind)
      expect(r.querySelector('svg.glyph')).not.toBeNull()
    }
    expect(p.rows()[1]!.querySelector('.sr-state')!.className).toContain('online')
  })

  it('arrows move through the rows and wrap, Enter opens the active one', async () => {
    const p = page()
    installSearch(document, served(data))
    await p.type('strfry')
    expect(p.active()).toBe(p.rows()[0])
    expect(p.rows()[0]!.getAttribute('aria-selected')).toBe('true')
    expect(key(p.input, 'ArrowDown').defaultPrevented).toBe(true)
    expect(p.active()).toBe(p.rows()[1])
    key(p.input, 'ArrowUp')
    key(p.input, 'ArrowUp')
    expect(p.active()).toBe(p.rows()[2])
    key(p.input, 'ArrowDown')
    expect(p.active()).toBe(p.rows()[0])
    key(p.input, 'ArrowDown')

    const opened = vi.fn((e: Event) => e.preventDefault())
    p.rows()[1]!.addEventListener('click', opened)
    expect(key(p.input, 'Enter').defaultPrevented).toBe(true)
    expect(opened).toHaveBeenCalledTimes(1)
    // opening a result puts the search away
    flushSync()
    expect(p.input.value).toBe('')
    expect(p.rows()).toEqual([])
    expect(p.input.getAttribute('aria-expanded')).toBe('false')
  })

  it('a new query starts from the first row again', async () => {
    const p = page()
    installSearch(document, served(data))
    await p.type('strfry')
    key(p.input, 'ArrowDown')
    await p.type('o: strfry')
    expect(p.active()).toBe(p.rows()[0])
    expect(p.rows().map((r) => r.dataset.kind)).toEqual(['operator'])
    expect(p.rows()[0]!.textContent).toContain('2 relays on strfry')
  })

  it('says when nothing matches, and Enter then does nothing', async () => {
    const p = page()
    installSearch(document, served(data))
    await p.type('zzzqqq')
    expect(document.querySelector('.sr-none')!.textContent).toBe('nothing matches zzzqqq')
    expect(key(p.input, 'Enter').defaultPrevented).toBe(true)
  })

  it('Escape closes the list, the down arrow brings it back, leaving the field closes it', async () => {
    const p = page()
    installSearch(document, served(data))
    await p.type('strfry')
    expect(key(p.input, 'Escape').defaultPrevented).toBe(true)
    expect(p.rows()).toEqual([])
    expect(p.input.value).toBe('strfry')
    key(p.input, 'ArrowDown')
    expect(p.rows()).toHaveLength(3)
    p.input.dispatchEvent(new FocusEvent('blur', { relatedTarget: document.body }))
    flushSync()
    expect(p.rows()).toEqual([])
  })

  it('pressing a row keeps the focus in the field', async () => {
    const p = page()
    installSearch(document, served(data))
    await p.type('strfry')
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    p.rows()[1]!.dispatchEvent(down)
    expect(down.defaultPrevented).toBe(true)
  })

  it('stays a plain form when the data cannot be had, and tries again on the next use', async () => {
    const p = page()
    const bad = served(null, false)
    installSearch(document, bad)
    await p.type('strfry')
    expect(p.rows()).toEqual([])
    expect(key(p.input, 'Enter').defaultPrevented).toBe(false)
    await expect(loadSearch(served({ v: 0 }))).rejects.toThrow('unusable')
    const s = await loadSearch(served(data))
    expect(s('haven').groups[0]!.hits[0]!.title).toBe('haven')
  })

  it('the dialog always shows its list, closes on a result or its backdrop, and opens empty', async () => {
    page()
    installSearch(document, served(data))
    const dialog = document.querySelector('dialog')!
    dialog.close = vi.fn(() => {
      dialog.removeAttribute('open')
      dialog.dispatchEvent(new Event('close'))
    })
    dialog.setAttribute('open', '')
    const input = dialog.querySelector('input')!
    input.focus()
    input.value = 'alice'
    input.dispatchEvent(new Event('input'))
    await settle()
    const rows = [...dialog.querySelectorAll<HTMLElement>('[role="option"]')]
    expect(rows.map((r) => r.dataset.kind)).toEqual(['operator', 'relay', 'relay'])
    expect(dialog.querySelector('.sr')!.className).toContain('in-dialog')
    rows[0]!.addEventListener('click', (e) => e.preventDefault())
    key(input, 'Enter')
    expect(dialog.close).toHaveBeenCalledTimes(1)
    expect(input.value).toBe('')

    dialog.setAttribute('open', '')
    dialog.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(dialog.close).toHaveBeenCalledTimes(2)
    dialog.setAttribute('open', '')
    expect(key(input, 'Escape').defaultPrevented).toBe(true)
    expect(dialog.close).toHaveBeenCalledTimes(3)
  })
})
