import { describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { mountTableIslands } from './mount.ts'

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
  it('mounts the software page view from the twin: columns, share bar, sort in the URL, row open', async () => {
    history.replaceState(null, '', '/software/')
    const software = [
      {
        family: 'haven',
        path: '/software/haven/',
        url: null,
        relays: 2,
        versions: { '1': 2 },
        online: 1,
        operators: 1,
        top: '1',
        spread: [2],
      },
      {
        family: 'strfry',
        path: '/software/strfry/',
        url: 'https://github.com/hoytech/strfry',
        relays: 6,
        versions: { '1.1.3': 4, '1.0.4': 2 },
        online: 6,
        operators: 3,
        top: '1.1.3',
        spread: [4, 2],
      },
    ]
    document.body.innerHTML =
      '<span data-shown-n>?</span><div data-table-island-host="software" data-total="10"><div data-static-table="software">static</div></div>'
    expect(await mountTableIslands(document, fake({ data: software }))).toBe(1)
    flushSync()
    await tick()
    expect(document.querySelector('[data-static-table]')).toBeNull()
    // the note: families and the HHI of their relay counts ((6/8)² + (2/8)² = 0.625)
    expect(document.querySelector('.app-row > .muted')!.textContent).toBe('2 families · hhi 0.625')
    const names = () => [...document.querySelectorAll('tbody .sw-link')].map((a) => a.textContent)
    // most deployed first, as in the mockup, with no header marked
    expect(names()).toEqual(['strfry', 'haven'])
    expect(
      [...document.querySelectorAll('thead th')].map((t) => [t.textContent, t.getAttribute('aria-sort')]),
    ).toEqual([
      ['family', null],
      ['deployed', null],
      ['share', null],
      ['online', null],
      ['versions', null],
      ['most deployed', null],
      ['spread', null],
      ['operators', null],
    ])
    const cells = (i: number) => [...document.querySelectorAll('tbody tr')[i]!.querySelectorAll('td')]
    // share of every relay in the snapshot (data-total), online share, versions, top version, operators
    expect(cells(0).map((c) => c.textContent)).toEqual([
      'strfry',
      '6',
      '60.0%',
      '100%',
      '2',
      '1.1.3',
      '',
      '3',
    ])
    expect(cells(1).map((c) => c.textContent)).toEqual(['haven', '2', '20.0%', '50%', '1', '1', '', '1'])
    // the spread: the top counts against the first, 2–14 px
    expect([...cells(0)[6]!.querySelectorAll<HTMLElement>('.vspread i')].map((i) => i.style.height)).toEqual([
      '14px',
      '7px',
    ])
    expect(cells(0)[6]!.querySelector('.vspread')!.getAttribute('aria-label')).toBe('2 versions')
    // the inline share bar: each family links to the relays table filtered to it; "other" is empty here
    const seg = [...document.querySelectorAll<HTMLElement>('.share-inline .share > *')]
    expect(seg.map((x) => [x.tagName, x.style.width])).toEqual([
      ['A', '75%'],
      ['A', '25%'],
      ['SPAN', '0%'],
    ])
    const href = new URL(seg[0]!.getAttribute('href')!, 'https://x')
    expect(href.pathname).toBe('/relays/')
    const f = JSON.parse(atob(href.searchParams.get('f')!.replace(/-/g, '+').replace(/_/g, '/')))
    expect(f).toEqual({ mode: 'and', items: [{ f: 'software', op: 'in', v: ['strfry'] }] })
    expect(document.querySelector('.share-inline .share-legend')!.textContent).toBe(
      'strfry 75.0%haven 25.0%other 0.0%',
    )
    // header sort: deployed ascending, then descending; the URL keeps it
    const th = (label: string) =>
      [...document.querySelectorAll<HTMLElement>('thead th')].find((t) => t.textContent === label)!
    th('deployed').click()
    flushSync()
    expect(names()).toEqual(['haven', 'strfry'])
    expect(th('deployed').getAttribute('aria-sort')).toBe('ascending')
    expect(location.search).toContain('sort=relays%3Aasc')
    th('deployed').click()
    flushSync()
    expect(th('deployed').getAttribute('aria-sort')).toBe('descending')
    expect(names()).toEqual(['strfry', 'haven'])
    th('family').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    flushSync()
    expect(th('family').getAttribute('aria-sort')).toBe('ascending')
    expect(th('deployed').getAttribute('aria-sort')).toBeNull()
    expect(names()).toEqual(['haven', 'strfry'])
    // share, most deployed and spread do not sort
    for (const l of ['share', 'most deployed', 'spread']) {
      th(l).click()
      flushSync()
      expect(th(l).getAttribute('aria-sort')).toBeNull()
    }
    expect(document.querySelector('[data-shown-n]')!.textContent).toBe('2')
    // a row click follows its link
    let followed = ''
    const a = document.querySelector<HTMLAnchorElement>('tbody tr a')!
    a.addEventListener('click', (e) => {
      e.preventDefault()
      followed = a.getAttribute('href')!
    })
    ;(document.querySelector('tbody tr td.num') as HTMLElement).click()
    expect(followed).toBe('/software/haven/')
    history.replaceState(null, '', location.pathname)
  })
  it('mounts the monitors page view from the twin: sort, presets, the use column and the map view', async () => {
    history.replaceState(null, '', '/monitors/')
    localStorage.clear()
    localStorage.setItem('nw.monitors.hideInactive', 'off') // both fixture monitors are inactive
    document.body.innerHTML =
      `<span data-shown-n>?</span><div data-table-island-host="monitors" data-at="1000000" data-monitors="${pk('a')}"><div data-static-table="monitors">static</div></div>` +
      '<div data-table-island-host="nope"></div><div data-table-island-host="software" data-src="https://evil/x"></div>'
    expect(await mountTableIslands(document, fake({ data: monitors }))).toBe(1)
    flushSync()
    await tick()
    expect(document.querySelector('[data-static-table]')).toBeNull()
    const names = () => {
      const local = document.querySelector('tbody tr:first-child[data-local-monitor]')!
      expect(local.querySelector('a')?.getAttribute('href')).toBe('/monitors/local/')
      expect(local.querySelector('input')).toBeNull()
      return [...document.querySelectorAll('tbody tr[data-pubkey] .mon-name')].map((a) => a.textContent)
    }
    // the monitors in use first (alpha is a default), then by activity
    expect(names()).toEqual(['alpha', 'beta'])
    expect(document.querySelector('[data-shown-n]')!.textContent).toBe('2')
    expect(document.querySelector('.statline')!.textContent).toMatch(/0 on schedule.*2 inactive.*1 in use/)
    // the use control is the first column
    expect(document.querySelector('thead th')!.textContent).toBe('use')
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
    // the rich dropdowns: open the trigger, then take the option
    const choose = async (label: string, value: string) => {
      document.querySelector<HTMLButtonElement>(`button[role="combobox"][aria-label="${label}"]`)!.click()
      await vi.waitFor(() =>
        expect(document.querySelector(`[role="listbox"][aria-label="${label}"]`)).not.toBeNull(),
      )
      document
        .querySelector<HTMLElement>(`[role="listbox"][aria-label="${label}"] [data-value="${value}"]`)!
        .click()
      flushSync()
    }
    await choose('field', 'seen')
    await choose('operator', 'gt')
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
    // use: the default monitor is used automatically; ticking another makes a saved choice
    expect(document.querySelector<HTMLInputElement>('input[aria-label="use alpha"]')!.checked).toBe(true)
    expect(document.querySelector('.mode-note')!.textContent).toContain('using the default monitors')
    document.querySelector<HTMLInputElement>('input[aria-label="use beta"]')!.click()
    flushSync()
    expect(document.querySelector('.mode-note')!.textContent).toContain('your choice · 2 monitors')
    expect(document.querySelector('.statline')!.textContent).toMatch(/2 in use/)
    expect(JSON.parse(localStorage.getItem('nw.prefs.v1')!)['monitors.selected']).toHaveLength(2)
    document.querySelector<HTMLInputElement>('input[aria-label="use beta"]')!.click()
    document.querySelector<HTMLInputElement>('input[aria-label="use alpha"]')!.click()
    flushSync()
    // never saved empty: the last one stays chosen until "use the defaults"
    expect(document.querySelector('.mode-note')!.textContent).toContain('your choice · 1 monitors')
    ;[...document.querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.textContent === 'use the defaults')!
      .click()
    flushSync()
    expect(document.querySelector('.mode-note')!.textContent).toContain('using the default monitors')
    // hide inactive: both are inactive; the one in use stays so it can be unticked
    const hide = document.querySelector<HTMLInputElement>('.mon-hide input')!
    hide.click()
    flushSync()
    expect(names()).toEqual(['alpha'])
    expect(localStorage.getItem('nw.monitors.hideInactive')).toBe('on')
    hide.click()
    flushSync()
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
  it('mounts the operators page view from the twin: columns, search and sort in the URL, row open', async () => {
    history.replaceState(null, '', '/operators/')
    const npubC = 'npub1' + 'c'.repeat(58)
    const operators = [
      {
        pubkey: pk('c'),
        path: `/operators/${npubC}/`,
        name: 'carol',
        nip05: 'carol@example.com',
        relays: ['wss://a', 'wss://b'],
        online: 2,
        software: [
          ['strfry', 1],
          ['haven', 1],
        ],
        countries: ['us'],
        hosting: [['Hetzner', 2]],
      },
      {
        pubkey: pk('d'),
        path: '/operators/npub1ddd/',
        name: null,
        relays: ['wss://c', 'wss://d', 'wss://e'],
        online: 1,
        software: [['nostr-rs-relay', 3]],
        countries: [],
        hosting: [['unknown', 3]],
      },
    ]
    document.body.innerHTML =
      '<span data-shown-n>?</span><div data-table-island-host="operators" data-known="659"><div data-static-table="operators">static</div></div>'
    expect(await mountTableIslands(document, fake({ data: operators }))).toBe(1)
    flushSync()
    await tick()
    expect(document.querySelector('[data-static-table]')).toBeNull()
    expect(document.querySelector('.app-row > .muted')!.textContent).toBe(
      '659 known · nip-11 pubkey and 30166 p tags',
    )
    const names = () => [...document.querySelectorAll('tbody .op-name')].map((a) => a.textContent)
    // most relays first, as in the mockup; an unnamed operator is its short npub
    expect(names()).toEqual(['npub1ddd…1ddd', 'carol'])
    expect(
      [...document.querySelectorAll('thead th')].map((t) => [t.textContent, t.getAttribute('aria-sort')]),
    ).toEqual([
      ['operator', null],
      ['relays', 'descending'],
      ['online', null],
      ['software mix', null],
      ['countries', null],
      ['hosting', null],
      ['identity', null],
    ])
    const carol = document.querySelectorAll('tbody tr')[1]!
    expect(carol.querySelector('.sub')!.textContent).toBe(`${npubC.slice(0, 10)}…${npubC.slice(-4)}`)
    // every relay online: the count is lit
    expect(carol.querySelector('.ok-text')!.textContent).toBe('2')
    expect([...carol.querySelectorAll<HTMLElement>('.share span')].map((x) => x.style.width)).toEqual([
      '50%',
      '50%',
    ])
    expect(carol.querySelector('.op-mix-l')!.textContent).toBe('strfry · haven')
    // a claimed nip-05 is not shown as verified
    expect(carol.querySelector('.badge')!.textContent).toBe('nip-05')
    expect(carol.querySelector('.badge')!.classList.contains('ok')).toBe(false)
    const dee = document.querySelectorAll('tbody tr')[0]!
    expect(dee.querySelector('.sub')!.textContent).toBe('no profile')
    expect(dee.querySelectorAll('td')[4]!.textContent).toBe('—')
    expect(dee.querySelector('.badge')!.textContent).toBe('unverified')
    // header sort: relays ascending (it was the default descending), then the operator name
    const th = (label: string) =>
      [...document.querySelectorAll<HTMLElement>('thead th')].find((t) => t.textContent === label)!
    th('relays').click()
    flushSync()
    expect(names()).toEqual(['carol', 'npub1ddd…1ddd'])
    expect(th('relays').getAttribute('aria-sort')).toBe('ascending')
    expect(location.search).toContain('sort=relays%3Aasc')
    th('online').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    flushSync()
    expect(th('online').getAttribute('aria-sort')).toBe('ascending')
    expect(th('relays').getAttribute('aria-sort')).toBeNull()
    expect(names()).toEqual(['npub1ddd…1ddd', 'carol'])
    // software mix does not sort
    th('software mix').click()
    flushSync()
    expect(th('software mix').getAttribute('aria-sort')).toBeNull()
    // search: the URL keeps it, the status count follows
    const input = document.querySelector<HTMLInputElement>('input[aria-label="search operators"]')!
    input.value = 'carol'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    expect(names()).toEqual(['carol'])
    expect(location.search).toContain('q=carol')
    expect(document.querySelector('[data-shown-n]')!.textContent).toBe('1')
    input.value = 'nobody'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    expect(document.querySelector('tbody .empty')!.textContent).toBe('no operators match this search.')
    input.value = ''
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    // a row click follows its link; clicks on the link itself are left alone
    let followed = ''
    const a = document.querySelector<HTMLAnchorElement>('tbody tr a')!
    a.addEventListener('click', (e) => {
      e.preventDefault()
      followed = a.getAttribute('href')!
    })
    ;(document.querySelector('tbody tr td.num') as HTMLElement).click()
    expect(followed).toBe(a.getAttribute('href'))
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
