import { describe, expect, it } from 'vitest'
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
  it('mounts from the twin, hides the static table and filters', async () => {
    document.body.innerHTML =
      '<div data-static-table="monitors">static</div><div data-table-island-host="monitors"></div>' +
      '<div data-table-island-host="nope"></div><div data-table-island-host="software" data-src="https://evil/x"></div>'
    expect(await mountTableIslands(document, fake({ data: monitors }))).toBe(1)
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
