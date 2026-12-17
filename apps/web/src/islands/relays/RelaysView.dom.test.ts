import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render } from '@testing-library/svelte'
import { tick } from 'svelte'
import RelaysView from './RelaysView.svelte'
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
    document.body.insertAdjacentHTML('beforeend', '<b data-shown-n></b>')
    const ui = render(RelaysView, { relays: rows, pool: 8 })
    const count = () => document.querySelector('[data-shown-n]')!.textContent
    // mockup defaults: the online preset (its rule as a chip) and open RTT ascending
    await tick()
    expect(count()).toBe('20')
    expect(ui.getByRole('button', { name: 'online' }).getAttribute('aria-pressed')).toBe('true')
    expect(ui.getByLabelText('active filters').textContent).toContain('state is any of online')
    expect(ui.container.querySelector('th[aria-sort="ascending"]')?.textContent).toContain('open ms')
    await fireEvent.click(ui.getByRole('button', { name: 'all' }))
    expect(count()).toBe('30')
    expect(location.search).toContain('preset=all')
    await fireEvent.input(ui.getByLabelText('search relays'), { target: { value: 'r1' } })
    await fireEvent.click(ui.getByRole('button', { name: /^filter$/ }))
    await fireEvent.click(ui.getByRole('button', { name: 'rule' }))
    expect(ui.getByLabelText('active filters').textContent).toContain('open ms < 400')
    await fireEvent.click(ui.getByRole('button', { name: 'any' }))
    await fireEvent.click(ui.getByRole('button', { name: 'all', pressed: false }))
    for (const f of ['state', 'paid', 'nips', 'host', 'last']) {
      await fireEvent.change(ui.getByLabelText('field'), { target: { value: f } })
      const group = ui.queryByRole('group', { name: 'value' })
      if (group) await fireEvent.click(group.querySelector('button')!)
      else await fireEvent.input(ui.getByLabelText('value'), { target: { value: '1h' } })
    }
    await fireEvent.change(ui.getByLabelText('field'), { target: { value: 'open' } })
    await fireEvent.change(ui.getByLabelText('operator'), { target: { value: 'between' } })
    await fireEvent.input(ui.getByLabelText('upper value'), { target: { value: '900' } })
    await fireEvent.input(ui.getByLabelText('preset name'), { target: { value: 'mine' } })
    await fireEvent.click(ui.getByRole('button', { name: 'save as preset' }))
    expect(ui.getByRole('button', { name: 'mine' }).getAttribute('aria-pressed')).toBe('true')
    await fireEvent.click(ui.getByRole('button', { name: 'manage presets' }))
    await fireEvent.change(ui.getByLabelText('rename mine'), { target: { value: 'renamed' } })
    await fireEvent.click(ui.getByRole('switch', { name: 'pin renamed' }))
    for (const n of ['move up', 'move down', 'copy share link', 'delete renamed']) {
      const b = ui.getAllByRole('button', { name: n }).find((x) => !(x as HTMLButtonElement).disabled)
      if (b) await fireEvent.click(b)
    }
    await fireEvent.click(ui.getByRole('button', { name: 'columns' }))
    await fireEvent.click(ui.getAllByRole('checkbox')[1]!)
    await fireEvent.click(ui.getAllByRole('button', { name: 'move right' })[0]!)
    await fireEvent.click(ui.getAllByRole('button', { name: 'move left' })[1]!)
    await fireEvent.input(ui.getByLabelText('column set name'), { target: { value: 'set' } })
    await fireEvent.click(ui.getByRole('button', { name: 'save set' }))
    await fireEvent.change(ui.getByLabelText('column set'), { target: { value: 'latency' } })
    expect(location.search).toContain('cols=host')
    await fireEvent.click(ui.getByRole('button', { name: 'reset to default' }))
    await fireEvent.click(ui.getByRole('button', { name: 'columns' }))
    for (const h of ui.getAllByRole('columnheader').slice(1, 3)) {
      await fireEvent.click(h)
      await fireEvent.keyDown(h, { key: 'Enter' })
    }
    await fireEvent.click(ui.getByTitle('pause live updates in the table'))
    expect(ui.getByText('resume')).toBeTruthy()
    await fireEvent.click(ui.getByTitle('pause live updates in the table'))
    await fireEvent.click(ui.getByRole('button', { name: 'copy link to this view' }))
    for (const v of ['cards', 'charts', 'map', 'globe', 'table']) {
      await fireEvent.click(ui.getByRole('button', { name: new RegExp(`^${v}$`) }))
      await tick()
      if (v === 'cards') expect(ui.container.querySelectorAll('a.card').length).toBeGreaterThan(0)
      if (v === 'charts') expect(ui.getByRole('img', { name: /histogram/ })).toBeTruthy()
    }
    // the view switcher is the mockup's .seg-ctl: a group of pressed/unpressed buttons
    expect(ui.getByRole('button', { name: /^table$/ }).getAttribute('aria-pressed')).toBe('true')
    expect(ui.getByRole('button', { name: /^cards$/ }).getAttribute('aria-pressed')).toBe('false')
    ui.unmount()
    document.querySelector('[data-shown-n]')?.remove()
  })
})
