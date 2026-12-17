import { describe, expect, it } from 'vitest'
import { flushSync, mount } from 'svelte'
import { mountTableIslands } from './mount.ts'
import TableView from './TableView.svelte'
import { monitorsSpec } from '../../table/others.ts'

const pk = (c: string) => c.repeat(64)
const monitors = [
  {
    pubkey: pk('a'),
    path: '/monitors/npub1a/',
    name: 'alpha',
    nostrwatch: true,
    frequency: 60,
    checks: ['open'],
    networks: [],
    relaysSeen: 3,
    lastReport: null,
  },
  {
    pubkey: pk('b'),
    path: '/monitors/npub1b/',
    name: 'beta',
    nostrwatch: false,
    frequency: 60,
    checks: [],
    networks: [],
    relaysSeen: 9,
    lastReport: null,
  },
]
const fake = (body: unknown) => (async () => ({ json: async () => body })) as unknown as typeof fetch
const tick = () => new Promise((r) => setTimeout(r, 0))

describe('table islands mount', () => {
  // the generic island (operators, software), driven here with the monitors spec it was built on
  it('TableView hides the static table, filters, sorts and keeps presets', async () => {
    document.body.innerHTML = '<div data-static-table="monitors">static</div><div id="host"></div>'
    const spec = monitorsSpec()
    mount(TableView, {
      target: document.getElementById('host')!,
      props: { spec: spec as never, rows: spec.toRows(monitors) as never[] },
    })
    flushSync()
    await tick()
    expect(document.querySelector<HTMLElement>('[data-static-table]')!.hidden).toBe(true)
    const links = () => [...document.querySelectorAll('[role="row"] a')].map((a) => a.textContent)
    expect(links()).toEqual(['alpha', 'beta'])
    const search = document.querySelector<HTMLInputElement>('input[type="search"]')!
    search.value = 'bet'
    search.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    expect(links()).toEqual(['beta'])
    search.value = ''
    search.dispatchEvent(new Event('input', { bubbles: true }))
    // sort by relays seen, twice for descending
    const seen = [...document.querySelectorAll<HTMLButtonElement>('.sort')].find(
      (b) => b.textContent === 'relays seen',
    )!
    seen.click()
    flushSync()
    seen.click()
    flushSync()
    expect(links()).toEqual(['beta', 'alpha'])
    expect(seen.parentElement!.getAttribute('aria-sort')).toBe('descending')
    seen.click()
    flushSync()
    expect(seen.parentElement!.getAttribute('aria-sort')).toBe('ascending')
    // preset chip
    const official = [...document.querySelectorAll<HTMLButtonElement>('.chip')].find(
      (b) => b.textContent === 'nostr.watch',
    )!
    official.click()
    flushSync()
    expect(links()).toEqual(['alpha'])
    expect(location.search).toContain('preset=official')
    // remove the rule chip, toggle mode
    document.querySelector<HTMLButtonElement>('.mode')!.click()
    flushSync()
    document.querySelector<HTMLButtonElement>('[aria-label="remove filter"]')!.click()
    flushSync()
    expect(links()).toHaveLength(2)
    // filter builder: add a numeric rule and save it as a preset
    ;[...document.querySelectorAll<HTMLButtonElement>('.tool')]
      .find((b) => b.textContent!.startsWith('filter'))!
      .click()
    flushSync()
    const field = document.querySelector<HTMLSelectElement>('select[aria-label="field"]')!
    field.value = 'seen'
    field.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
    const op = document.querySelector<HTMLSelectElement>('select[aria-label="operator"]')!
    op.value = 'gt'
    op.dispatchEvent(new Event('change', { bubbles: true }))
    const val = document.querySelector<HTMLInputElement>('input[aria-label="value"]')!
    val.value = '5'
    val.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    ;[...document.querySelectorAll<HTMLButtonElement>('.tool')]
      .find((b) => b.textContent === 'add rule')!
      .click()
    flushSync()
    expect(links()).toEqual(['beta'])
    const name = document.querySelector<HTMLInputElement>('input[aria-label="preset name"]')!
    name.value = 'busy'
    name.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    ;[...document.querySelectorAll<HTMLButtonElement>('.tool')]
      .find((b) => b.textContent === 'save as preset')!
      .click()
    flushSync()
    expect(localStorage.getItem('nw.presets.v1')).toContain('"monitors"')
    // bool field shows a yes/no select
    field.value = 'official'
    field.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
    expect(document.querySelector('select[aria-label="value"]')).not.toBeNull()
    // columns: toggle one off, apply a set, save, reset
    ;[...document.querySelectorAll<HTMLButtonElement>('.tool')]
      .find((b) => b.textContent === 'columns')!
      .click()
    flushSync()
    const boxes = document.querySelectorAll<HTMLInputElement>('[aria-label="columns"] input[type="checkbox"]')
    boxes[1]!.click()
    flushSync()
    expect(location.search).toContain('cols=')
    ;[...document.querySelectorAll<HTMLButtonElement>('[aria-label="columns"] .chip')]
      .find((b) => b.textContent === 'compact')!
      .click()
    flushSync()
    expect(document.querySelectorAll('[role="columnheader"]')).toHaveLength(2)
    const cs = document.querySelector<HTMLInputElement>('input[aria-label="column set name"]')!
    cs.value = 'mine'
    cs.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    ;[...document.querySelectorAll<HTMLButtonElement>('.tool')]
      .find((b) => b.textContent === 'save columns')!
      .click()
    ;[...document.querySelectorAll<HTMLButtonElement>('.tool')]
      .find((b) => b.textContent === 'reset')!
      .click()
    flushSync()
    expect(document.querySelectorAll('[role="columnheader"]')).toHaveLength(5)
    history.replaceState(null, '', location.pathname)
  })
  it('mounts the monitors page view from the twin: sort, presets, the use column and the map view', async () => {
    history.replaceState(null, '', '/monitors/')
    localStorage.clear()
    document.body.innerHTML =
      '<span data-shown-n>?</span><div data-table-island-host="monitors" data-at="1000000"><div data-static-table="monitors">static</div></div>' +
      '<div data-table-island-host="nope"></div><div data-table-island-host="software" data-src="https://evil/x"></div>'
    expect(await mountTableIslands(document, fake({ data: monitors }))).toBe(1)
    flushSync()
    await tick()
    expect(document.querySelector('[data-static-table]')).toBeNull()
    const names = () => [...document.querySelectorAll('tbody .mon-name')].map((a) => a.textContent)
    // most relays seen first, as in the mockup
    expect(names()).toEqual(['beta', 'alpha'])
    expect(document.querySelector('[data-shown-n]')!.textContent).toBe('2')
    expect(document.querySelector('.statline')!.textContent).toMatch(/0 on schedule.*2 reporting/)
    // a sortable header: ascending, then descending
    const th = [...document.querySelectorAll<HTMLElement>('thead th')].find(
      (t) => t.textContent === 'relays',
    )!
    th.click()
    flushSync()
    expect(names()).toEqual(['alpha', 'beta'])
    expect(th.getAttribute('aria-sort')).toBe('ascending')
    th.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    flushSync()
    expect(th.getAttribute('aria-sort')).toBe('descending')
    expect(location.search).toContain('sort=seen')
    // the state column does not sort
    const state = [...document.querySelectorAll<HTMLElement>('thead th')].find(
      (t) => t.textContent === 'state',
    )!
    expect(state.tabIndex).toBe(-1)
    // the filter builder: a preset, a rule, a saved preset, clear
    const filter = () =>
      [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => /^filter/.test(b.textContent!))!
    filter().click()
    flushSync()
    const chip = (n: string) =>
      [...document.querySelectorAll<HTMLButtonElement>('[aria-label="presets"] .chip')].find(
        (b) => b.textContent === n,
      )!
    chip('nostr.watch').click()
    flushSync()
    expect(names()).toEqual(['alpha'])
    expect(location.search).toContain('preset=official')
    expect(filter().textContent).toBe('filter · 1')
    const btn = (n: string) =>
      [...document.querySelectorAll<HTMLButtonElement>('.fb-pop button')].find((b) => b.textContent === n)!
    btn('any').click()
    btn('no').click()
    flushSync()
    expect(names()).toEqual(['beta'])
    document.querySelector<HTMLButtonElement>('[aria-label="remove rule"]')!.click()
    flushSync()
    btn('rule').click()
    flushSync()
    const field = document.querySelector<HTMLSelectElement>('select[aria-label="field"]')!
    field.value = 'seen'
    field.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
    const op = document.querySelector<HTMLSelectElement>('select[aria-label="operator"]')!
    op.value = 'gt'
    op.dispatchEvent(new Event('change', { bubbles: true }))
    const val = document.querySelector<HTMLInputElement>('input[aria-label="value"]')!
    val.value = '5'
    val.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    expect(names()).toEqual(['beta'])
    const name = document.querySelector<HTMLInputElement>('input[aria-label="preset name"]')!
    name.value = 'busy'
    name.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    btn('save as preset').click()
    flushSync()
    expect(localStorage.getItem('nw.presets.v1')).toContain('"monitors"')
    expect(chip('busy').getAttribute('aria-pressed')).toBe('true')
    btn('clear').click()
    flushSync()
    expect(names()).toHaveLength(2)
    btn('done').click()
    flushSync()
    expect(document.querySelector('.fb-pop')).toBeNull()
    // use: the nostr.watch monitor is automatic; ticking another makes a saved custom selection
    expect(document.querySelector('.badge.live')!.textContent).toBe('auto')
    document.querySelector<HTMLInputElement>('input[aria-label="use beta"]')!.click()
    flushSync()
    expect(document.querySelector('.mode-note')!.textContent).toContain('custom selection · 2 monitors')
    expect(JSON.parse(localStorage.getItem('nw.prefs.v1')!)['monitors.selected']).toHaveLength(2)
    document.querySelector<HTMLInputElement>('input[aria-label="use beta"]')!.click()
    document.querySelector<HTMLInputElement>('input[aria-label="use alpha"]')!.click()
    flushSync()
    // never saved empty: the last one stays chosen until "back to auto"
    expect(document.querySelector('.mode-note')!.textContent).toContain('custom selection · 1 monitors')
    ;[...document.querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.textContent === 'back to auto')!
      .click()
    flushSync()
    expect(document.querySelector('.mode-note')!.textContent).toContain('auto:')
    // a row click opens its link
    let opened = ''
    document.addEventListener('click', (e) => {
      const a = (e.target as Element).closest('a')
      if (a) (e.preventDefault(), (opened = a.getAttribute('href')!))
    })
    document.querySelector<HTMLElement>('tbody tr td:nth-child(3)')!.click()
    expect(opened).toMatch(/^\/monitors\//)
    // the map view
    ;[...document.querySelectorAll<HTMLButtonElement>('.seg-ctl button')]
      .find((b) => b.textContent === 'map')!
      .click()
    flushSync()
    expect(location.search).toContain('view=map')
    expect(document.querySelector('.note')!.textContent).toBe('0 of 2 monitors publish a geohash')
    expect(document.querySelector('[data-napplet-slot="monitors-map"]')).not.toBeNull()
    ;[...document.querySelectorAll<HTMLButtonElement>('.seg-ctl button')]
      .find((b) => b.textContent === 'table')!
      .click()
    flushSync()
    expect(document.querySelector('table.dt')).not.toBeNull()
    history.replaceState(null, '', location.pathname)
  })
  it('skips empty data and failed fetches', async () => {
    document.body.innerHTML = '<div data-table-island-host="operators">static</div>'
    expect(await mountTableIslands(document, fake({ data: [] }))).toBe(0)
    expect(
      await mountTableIslands(document, (async () => {
        throw new Error('x')
      }) as unknown as typeof fetch),
    ).toBe(0)
    expect(document.body.textContent).toBe('static')
  })
})
