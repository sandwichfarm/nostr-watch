import { describe, expect, it } from 'vitest'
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
  it('leaves data sources to the status bar (the mockup toolbar has no sources button)', async () => {
    const ui = render(RelaysView, { relays: rows })
    expect(ui.container.querySelector('[data-toolbar-sources]')).toBeNull()
    expect(ui.queryByText(/^sources$/)).toBeNull()
    ui.unmount()
  })

  it('the status bar source popover writes the shared source prefs', async () => {
    const { prefs } = await import('../../prefs/store.ts')
    const { default: SourcePopover } = await import('../shell/SourcePopover.svelte')
    const ui = render(SourcePopover, { health: { rest: 'down' } })
    const box = ui.container.querySelector<HTMLInputElement>('[data-src="rest"] input[type="checkbox"]')!
    const before = (prefs().get('sources.enabled') as string[]).includes('rest')
    await fireEvent.click(box)
    expect((prefs().get('sources.enabled') as string[]).includes('rest')).toBe(!before)
    await fireEvent.click(box)
    expect((prefs().get('sources.enabled') as string[]).includes('rest')).toBe(before)
    ui.unmount()
  })

  it('drives filters, presets, columns and views', async () => {
    document.body.insertAdjacentHTML('beforeend', '<b data-shown-n></b>')
    const ui = render(RelaysView, { relays: rows, pool: 8 })
    const count = () => document.querySelector('[data-shown-n]')!.textContent
    // mockup defaults: the online preset (its rule as a chip) and the newest report first, which the URL leaves out
    await tick()
    expect(count()).toBe('20')
    expect(ui.getByRole('button', { name: 'online 20 relays' }).getAttribute('aria-pressed')).toBe('true')
    expect(ui.getByLabelText('active filters').textContent).toContain('state is any of online')
    expect(ui.container.querySelector('th[aria-sort="descending"]')?.textContent).toContain('last seen')
    await fireEvent.click(ui.getByRole('button', { name: 'all 30 relays' }))
    expect(count()).toBe('30')
    expect(location.search).toContain('preset=all')
    expect(location.search).not.toContain('sort=')
    await fireEvent.input(ui.getByLabelText('search relays'), { target: { value: 'r1' } })
    await fireEvent.click(ui.getByRole('button', { name: /^filter$/ }))
    await fireEvent.click(ui.getByRole('button', { name: 'rule' }))
    expect(ui.getByLabelText('active filters').textContent).toContain('open ms < 400')
    await fireEvent.click(ui.getByRole('button', { name: 'any' }))
    await fireEvent.click(ui.getByRole('button', { name: 'all', pressed: false }))
    /** a RichSelect (qol item 13): open its trigger, click the option */
    const choose = async (name: string, value: string) => {
      await fireEvent.click(ui.getByRole('combobox', { name }))
      await tick()
      await fireEvent.click(
        document.querySelector(`[role="listbox"][aria-label="${name}"] [data-value="${value}"]`)!,
      )
    }
    for (const f of ['state', 'paid', 'nips', 'host', 'last']) {
      await choose('field', f)
      const group =
        ui.queryByRole('group', { name: 'value' }) ?? ui.queryByRole('listbox', { name: /values$/ })
      if (group) await fireEvent.click(group.querySelector('button, [role="option"]')!)
      else await fireEvent.input(ui.getByLabelText('value'), { target: { value: '1h' } })
    }
    await choose('field', 'open')
    await choose('operator', 'between')
    await fireEvent.input(ui.getByLabelText('upper value'), { target: { value: '900' } })
    await fireEvent.input(ui.getByLabelText('preset name'), { target: { value: 'mine' } })
    await fireEvent.click(ui.getByRole('button', { name: 'save as preset' }))
    expect(ui.getByRole('button', { name: /^mine \d+ relays?$/ }).getAttribute('aria-pressed')).toBe('true')
    await fireEvent.click(ui.getByRole('button', { name: 'manage presets' }))
    await fireEvent.change(ui.getByLabelText('rename mine'), { target: { value: 'renamed' } })
    await fireEvent.click(ui.getByRole('switch', { name: 'pin renamed' }))
    for (const n of ['move up', 'move down', 'copy share link', 'delete renamed']) {
      const b = ui.getAllByRole('button', { name: n }).find((x) => !(x as HTMLButtonElement).disabled)
      if (b) await fireEvent.click(b)
    }
    await fireEvent.click(ui.getByRole('button', { name: 'columns' }))
    await fireEvent.click(ui.getAllByRole('checkbox')[1]!)
    await fireEvent.click(ui.getAllByRole('button', { name: /^move .+ down$/ })[0]!)
    await fireEvent.click(ui.getAllByRole('button', { name: /^move .+ up$/ })[1]!)
    await fireEvent.input(ui.getByLabelText('column set name'), { target: { value: 'set' } })
    await fireEvent.click(ui.getByRole('button', { name: 'save set' }))
    await choose('column set', 'latency')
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
    await fireEvent.click(ui.getByRole('button', { name: 'share link to this view' }))
    for (const v of ['cards', 'charts', 'map', 'table']) {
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
  it('draws the map view as the mockup panel: napplet, legend and caption', async () => {
    const geoRows = rows.map((r, i) => ({ ...r, geo: i % 2 ? ([10, 20] as [number, number]) : null }))
    history.replaceState(null, '', '/relays/?view=map')
    const ui = render(RelaysView, { relays: geoRows })
    await tick()
    const panel = ui.container.querySelector('.scrollpane.pad > .map[data-map-panel]')!
    expect(panel).not.toBeNull()
    expect(panel.querySelector('.napplet-slot.bare[data-napplet-slot="relays-map"]')).not.toBeNull()
    expect([...panel.querySelectorAll('.legend > span')].map((e) => e.textContent)).toEqual([
      'online',
      'stale',
      'offline',
      '■ monitor',
    ])
    expect(
      ui.container.querySelector('.scrollpane.pad > p.muted.note')!.textContent!.replace(/\s+/g, ' '),
    ).toMatch(
      /^\s*\d+ relays with a geohash · dots in each relay’s colour · cyan squares are nostr\.watch monitors\s*$/,
    )
    ui.unmount()
    history.replaceState(null, '', '/')
  })
  it('the map is filtered by the visitor, not by a relay that is offline under the default preset', async () => {
    const geoRows = rows.map((r) => ({ ...r, geo: [10, 20] as [number, number] }))
    history.replaceState(null, '', '/relays/?view=map')
    const ui = render(RelaysView, { relays: geoRows })
    const look = () =>
      new URL(
        ui.container.querySelector('[data-napplet-slot="relays-map"] iframe')!.getAttribute('src')!,
        location.href,
      ).searchParams.get('look')
    await tick()
    expect(look()).toBe('panel')
    const search = ui.getByLabelText('search relays')
    await fireEvent.input(search, { target: { value: 'r1' } })
    await tick()
    expect(look()).toBe('reach')
    await fireEvent.input(search, { target: { value: '' } })
    await tick()
    expect(look()).toBe('panel')
    ui.unmount()
    history.replaceState(null, '', '/')
  })
})

describe('RelaysView › NIP-66 freshness', () => {
  it('an old build mounts with the snapshot states intact, and the multiplier re-judges quietly', async () => {
    const { getSnapshot } = await import('../../data/snapshot.ts')
    const { agentPages } = await import('../../agents/pages.ts')
    const { prefs } = await import('../../prefs/store.ts')
    const { rejudge } = await import('../../table/row.ts')
    const snap = getSnapshot()
    const twin = agentPages(snap, 0).find((p) => p.path === '/relays/')!.json!() as unknown
    const raw = typeof twin === 'string' ? JSON.parse(twin) : twin
    const fx = toRows((raw as { data: unknown }).data)
    expect(fx.some((r) => r.reports?.length)).toBe(true)
    // the build and the browser agree: at the snapshot's time and the build multiplier nothing changes
    expect(rejudge(fx, snap.meta.freshnessMultiplier ?? 1.1, snap.meta.snapshotAt)).toBe(fx)
    const freqs = new Map(snap.monitors.map((m) => [m.pubkey.slice(0, 8), m.frequency ?? 0]))
    const online = fx.filter((r) => r.state === 'online').length
    document.body.insertAdjacentHTML('beforeend', '<b data-shown-n></b>')
    const count = () => Number(document.querySelector('[data-shown-n]')!.textContent)
    // the fixture is months old: judged at the wall clock every row would turn offline and the table would empty
    const ui = render(RelaysView, { relays: fx, freqs, snapshotAt: snap.meta.snapshotAt })
    await tick()
    expect(count()).toBe(online)
    // a stricter multiplier, still judged at the snapshot's time, can only keep or lose rows, quietly
    prefs().set('nip66.freshness', 1)
    await tick()
    expect(count()).toBeLessThanOrEqual(online)
    expect(ui.container.querySelector('.flash')).toBeNull()
    prefs().set('nip66.freshness', 2)
    await tick()
    expect(count()).toBeGreaterThanOrEqual(online)
    prefs().reset('nip66.freshness')
    await tick()
    expect(count()).toBe(online)
    ui.unmount()
    document.querySelector('[data-shown-n]')?.remove()
  })
})
