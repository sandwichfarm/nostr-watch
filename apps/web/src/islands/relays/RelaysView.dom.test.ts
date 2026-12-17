import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render } from '@testing-library/svelte'
import { tick } from 'svelte'
import RelaysView from './RelaysView.svelte'
import JsonView from './JsonView.svelte'
import { toRows } from '../../table/row.ts'

const rows = toRows(
  Array.from({ length: 30 }, (_, i) => ({
    url: `wss://r${i}.example/`,
    state: i % 3 ? 'online' : 'offline',
    rtt: { open: i * 50, read: null, write: 5 },
    nips: i % 2 ? [1, 42] : [1],
    software: { family: i % 2 ? 'strfry' : 'khatru', version: '1.0' },
    requirements: { payment: i === 4 },
    cc: 'de',
    seenBy: i,
    lastSeen: Math.floor(Date.now() / 1000) - i * 4000,
  })),
)

describe('RelaysView', () => {
  it('opens the shared source popover from the toolbar', async () => {
    const { prefs } = await import('../../prefs/store.ts')
    vi.stubGlobal('__nwHealth', {
      get: () => ({ 'rest:relays': { source: 'rest', state: 'down' } }),
      subscribe: () => () => {},
    })
    const ui = render(RelaysView, { relays: rows })
    const btn = ui.container.querySelector<HTMLButtonElement>('[data-toolbar-sources]')!
    await fireEvent.click(btn)
    expect(btn.getAttribute('aria-expanded')).toBe('true')
    const pop = ui.getByTestId('toolbar-sources')
    expect(pop.querySelector('[data-source-pop]')).not.toBeNull()
    const box = pop.querySelector<HTMLInputElement>('[data-src="rest"] input[type="checkbox"]')!
    const before = (prefs().get('sources.enabled') as string[]).includes('rest')
    await fireEvent.click(box)
    expect((prefs().get('sources.enabled') as string[]).includes('rest')).toBe(!before)
    await fireEvent.click(box)
    await fireEvent.click(btn)
    expect(ui.queryByTestId('toolbar-sources')).toBeNull()
    vi.unstubAllGlobals()
    ui.unmount()
  })

  it('drives filters, presets, columns and views', async () => {
    vi.stubGlobal('prompt', () => 'renamed')
    const ui = render(RelaysView, { relays: rows })
    const count = () => ui.container.querySelector('.count')!.textContent
    expect(count()).toContain('30 shown of 30')
    await fireEvent.click(ui.getByRole('button', { name: 'online' }))
    expect(count()).toContain('20 shown')
    expect(location.search).toContain('preset=online')
    await fireEvent.input(ui.getByLabelText('search relays'), { target: { value: 'r1' } })
    await fireEvent.click(ui.getByRole('button', { name: /^filter/ }))
    await fireEvent.click(ui.getByRole('button', { name: 'add rule' }))
    expect(ui.getByLabelText('active filters').textContent).toContain('open ms')
    await fireEvent.click(ui.getByTitle('match all / any'))
    await fireEvent.click(ui.getAllByRole('button', { name: 'remove filter' })[0]!)
    for (const f of ['state', 'paid', 'nips', 'host']) {
      await fireEvent.change(ui.getByLabelText('field'), { target: { value: f } })
      const v = ui.getByLabelText('value')
      if (v.tagName === 'SELECT')
        await fireEvent.change(v, { target: { value: (v as HTMLSelectElement).options[1]!.value } })
      else await fireEvent.input(v, { target: { value: '1,42' } })
    }
    await fireEvent.input(ui.getByLabelText('preset name'), { target: { value: 'mine' } })
    await fireEvent.click(ui.getByRole('button', { name: 'save as preset' }))
    await fireEvent.click(ui.getByRole('button', { name: 'presets…' }))
    for (const n of ['unpin', 'move up', 'move down', 'rename', 'delete'])
      await fireEvent.click(ui.getAllByRole('button', { name: n })[0]!)
    await fireEvent.click(ui.getByRole('button', { name: 'columns' }))
    await fireEvent.click(ui.getAllByRole('checkbox')[1]!)
    await fireEvent.click(ui.getAllByRole('button', { name: 'move right' })[0]!)
    await fireEvent.click(ui.getAllByRole('button', { name: 'move left' })[2]!)
    await fireEvent.input(ui.getByLabelText('column set name'), { target: { value: 'set' } })
    await fireEvent.click(ui.getByRole('button', { name: 'save columns' }))
    await fireEvent.click(ui.getByRole('button', { name: 'reset' }))
    for (const h of ui.getAllByRole('columnheader').slice(0, 2)) {
      await fireEvent.click(h)
      await fireEvent.click(h)
    }
    for (const v of ['cards', 'charts', 'map', 'globe', 'table']) {
      await fireEvent.click(ui.getByRole('button', { name: new RegExp(`^${v}$`) }))
      await tick()
    }
    // the view switcher is the mockup's .seg-ctl: a group of pressed/unpressed buttons
    expect(ui.getByRole('button', { name: /^table$/ }).getAttribute('aria-pressed')).toBe('true')
    expect(ui.getByRole('button', { name: /^cards$/ }).getAttribute('aria-pressed')).toBe('false')
  })
  it('JsonView renders text only and truncates', () => {
    const ui = render(JsonView, { value: { a: '<img src=x>' }, max: 8 })
    expect(ui.container.querySelector('img')).toBeNull()
    expect(ui.container.textContent).toContain('truncated')
    const cyc: Record<string, unknown> = {}
    cyc.self = cyc
    expect(render(JsonView, { value: cyc }).container.textContent).toContain('unserialisable')
  })
})
