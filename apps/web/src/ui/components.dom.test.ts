import { beforeAll, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/svelte'
import Slot from './fixtures/Slot.svelte'
import FillHost from './fixtures/FillHost.svelte'
import PanelHost from './fixtures/PanelHost.svelte'
import PopHost from './fixtures/PopHost.svelte'
import Button from './Button.svelte'
import Chip from './Chip.svelte'
import Collapsible from './Collapsible.svelte'
import CardGrid from './CardGrid.svelte'
import VitalsStrip from './VitalsStrip.svelte'
import Tabs from './Tabs.svelte'
import Sparkline from './Sparkline.svelte'
import UptimeStrip from './UptimeStrip.svelte'
import StateDot from './StateDot.svelte'
import Identicon from './Identicon.svelte'
import OperatorAvatar from './OperatorAvatar.svelte'
import Kbd from './Kbd.svelte'
import Lockup from './Lockup.svelte'
import TipHost from './fixtures/TipHost.svelte'

beforeAll(() => {
  // jsdom has no ResizeObserver (used by bind:clientHeight)
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
})

describe('OperatorAvatar', () => {
  const pubkey = 'a'.repeat(64)
  const src = '/relay-media/0123456789abcdef-icon.webp'
  it('shows the picture, and the identicon when there is none or it fails to load', async () => {
    const none = render(OperatorAvatar, { pubkey })
    expect(none.container.querySelector('svg.op-id')).toBeTruthy()
    expect(none.container.querySelector('img')).toBeNull()
    const { container } = render(OperatorAvatar, { pubkey, src })
    const img = container.querySelector('img')!
    expect(img.getAttribute('src')).toBe(src)
    expect(container.querySelector('svg')).toBeNull()
    await fireEvent.error(img)
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('svg.op-id')).toBeTruthy()
  })
})

describe('controls', () => {
  it('Button fires and supports variants and labels', async () => {
    const onclick = vi.fn()
    render(Slot, { is: Button, variant: 'primary', label: 'save', onclick, text: 'Save' })
    const b = screen.getByRole('button', { name: 'save' })
    expect(b.className).toContain('primary')
    await fireEvent.click(b)
    expect(onclick).toHaveBeenCalledOnce()
  })
  it('Chip is a toggle button when clickable, a span otherwise', () => {
    render(Slot, { is: Chip, pressed: true, onclick: () => {}, text: 'online' })
    expect(screen.getByRole('button', { name: 'online' }).getAttribute('aria-pressed')).toBe('true')
    const { container } = render(Slot, { is: Chip, text: 'tag' })
    expect(container.querySelector('span.chip')?.textContent).toBe('tag')
  })
})

describe('layout', () => {
  it('Panel keeps its label in its own header row and PageHeader renders title, count, actions, toolbar', () => {
    const { container } = render(PanelHost, { title: 'top movers · 24h' })
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('top movers · 24h')
    expect(container.querySelector('.panel-head .end a')?.getAttribute('href')).toBe('/x/')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('relays')
    expect(container.textContent).toContain('189 of 1,545')
    expect(container.querySelectorAll('.panel-row > .panel')).toHaveLength(2)
    expect(container.querySelectorAll('.panel')[1]!.querySelector('.panel-head')).toBeNull()
  })
  it('CardGrid sets its min track', () => {
    const { container } = render(Slot, { is: CardGrid, min: 300 })
    expect((container.querySelector('.cards') as HTMLElement).style.getPropertyValue('--card-min')).toBe(
      '300px',
    )
  })
  it('FillList renders all rows before measuring', () => {
    const { container } = render(FillHost, { items: ['a', 'b', 'c'] })
    expect(container.querySelectorAll('li')).toHaveLength(3)
  })
  it('VitalsStrip renders a joined strip with sparkline or note', () => {
    const { container } = render(VitalsStrip, {
      items: [
        { label: 'open', value: '419', unit: 'ms', spark: [1, 3, 2] },
        { label: 'nips', value: '6', note: '12 known' },
        { label: 'seen', value: 'now' },
      ],
    })
    expect(container.querySelectorAll('.vitals > .tile')).toHaveLength(3)
    expect(container.querySelector('.tile svg.spark path')).not.toBeNull()
    expect(container.textContent).toContain('12 known')
  })
  it('VitalsStrip keeps a spark’s place with a titled "—" when there is no series, and titles a delta', () => {
    const { container } = render(VitalsStrip, {
      items: [
        {
          label: 'online',
          value: '182',
          delta: { text: '—', title: 'no earlier snapshot' },
          noSpark: 'no history',
        },
        { label: 'countries', value: '20' },
      ],
    })
    const [a, b] = container.querySelectorAll('.vitals > .tile')
    const none = a!.querySelector('div.spark.none')!
    expect(none.getAttribute('title')).toBe('no history')
    expect(none.textContent?.trim()).toBe('—')
    expect(a!.querySelector('.delta.muted')!.getAttribute('title')).toBe('no earlier snapshot')
    expect(b!.querySelector('div.spark')!.childElementCount).toBe(0)
  })
  it('Tabs mark the current page', () => {
    render(Tabs, {
      tabs: [
        { href: '/a/', label: 'overview' },
        { href: '/b/', label: 'checks' },
      ],
      current: '/b/',
    })
    expect(screen.getByRole('link', { name: 'checks' }).getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('link', { name: 'overview' }).getAttribute('aria-current')).toBeNull()
  })
  it('Tabs carry a badge and an end link (mockup .subnav)', () => {
    const { container } = render(Tabs, {
      tabs: [{ href: '/a/', label: 'audit', badge: 'opt-in', badgeTitle: 'on demand' }],
      current: '/a/',
      end: { href: '/op/', label: 'operator' },
    })
    expect(container.querySelector('nav.subnav .count')?.getAttribute('title')).toBe('on demand')
    expect(container.querySelector('nav.subnav .spacer + a.out')?.getAttribute('href')).toBe('/op/')
  })
})

describe('data glyphs', () => {
  it('Sparkline is hidden without a label and an image with one', () => {
    const { container } = render(Sparkline, { values: [1, 2, 3] })
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    render(Sparkline, { values: [4, 5], label: 'rtt' })
    const img = screen.getByRole('img', { name: 'rtt' })
    expect(img.querySelector('path.trace')).not.toBeNull()
    expect(img.querySelector('rect.end')).not.toBeNull() // the mockup's live end cell
    // no data: the mockup's faint dash, not an empty chart
    const empty = render(Sparkline, { values: [], label: 'none' }).container
    expect(empty.querySelector('svg')).toBeNull()
    expect(empty.querySelector('.faint')?.textContent).toBe('—')
  })
  it('keeps the table strip painted and adds its daily tooltips only on hover', async () => {
    const { container } = render(UptimeStrip, { days: [1, 1, 0], small: true, deferHits: true })
    const bar = container.querySelector('.uptime')!
    expect(bar.querySelectorAll('.run')).toHaveLength(2)
    expect(bar.querySelectorAll('i')).toHaveLength(0)
    await fireEvent.pointerEnter(bar)
    expect(bar.querySelectorAll('i')).toHaveLength(3)
    expect(bar.querySelector('i')?.title).toBe('2 days ago: 100.0% up')
    await fireEvent.pointerLeave(bar)
    expect(bar.querySelectorAll('i')).toHaveLength(0)
  })
  it('UptimeStrip classifies cells and labels the mean', () => {
    const { container } = render(UptimeStrip, { days: [1, 0.8, 0, null], small: true })
    expect([...container.querySelectorAll('.uptime i')].map((i) => i.className)).toEqual([
      'up',
      'part',
      'down',
      'none',
    ])
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('uptime 60.0%')
    render(UptimeStrip, { days: [null] })
    expect(screen.getByRole('list', { name: 'no uptime data' })).toBeTruthy()
  })
  it('UptimeStrip is one continuous bar: same-status days merge, colour changes only at a status change', () => {
    const days = [1, 1, 1, 0.8, 0.8, null, null, 1, 0, 1]
    const { container } = render(UptimeStrip, { days })
    const bar = container.querySelector('.uptime')!
    const runs = [...bar.children]
    // only runs inside the bar: no gap or spacer elements, and no two neighbouring runs share a status
    expect(runs.every((r) => r.classList.contains('run'))).toBe(true)
    expect(runs.map((r) => r.className.replace('run ', ''))).toEqual([
      'up',
      'part',
      'none',
      'up',
      'down',
      'up',
    ])
    expect(runs.map((r) => (r as HTMLElement).style.flexGrow)).toEqual(['3', '2', '2', '1', '1', '1'])
    for (let i = 1; i < runs.length; i++) expect(runs[i]!.className).not.toBe(runs[i - 1]!.className)
    // every day keeps its own tooltip and keyboard focus (full size)
    const cells = [...bar.querySelectorAll('i')]
    expect(cells).toHaveLength(days.length)
    expect(cells[0]!.getAttribute('title')).toBe('9 days ago: 100.0% up')
    expect(cells[5]!.getAttribute('title')).toBe('4 days ago: no data')
    expect(cells[9]!.getAttribute('title')).toBe('today: 100.0% up')
    expect(cells.every((c) => c.getAttribute('tabindex') === '0')).toBe(true)
  })
  it('the uptime bar CSS draws no gap between days or runs', async () => {
    const { readFileSync } = await import('node:fs')
    const css = readFileSync(`${process.cwd()}/src/styles/components.css`, 'utf8')
    const rule = (sel: string) => css.split('\n').find((l) => l.startsWith(`${sel} {`)) ?? ''
    expect(rule('.uptime')).toMatch(/gap: 0/)
    expect(rule('.uptime.sm')).not.toMatch(/gap/)
    expect(rule('.uptime .run')).not.toMatch(/margin|gap: [1-9]/)
  })
  it('StateDot shows state text', () => {
    const { container } = render(StateDot, { state: 'stale' })
    expect(container.querySelector('.state.stale')?.textContent).toBe('stale')
  })
  it('Identicon is deterministic, mirrored and honours a supplied hue', () => {
    const a = render(Identicon, { seed: 'wss://nos.lol' }).container.innerHTML
    const b = render(Identicon, { seed: 'wss://nos.lol' }).container.innerHTML
    expect(a).toBe(b)
    const { container } = render(Identicon, { seed: 'x', hue: 120 })
    expect((container.querySelector('svg') as SVGElement).style.color).toBe('rgb(98, 218, 98)')
  })
  it('Kbd and Lockup render', () => {
    const { container } = render(Kbd, { keys: ['⌘', 'K'] })
    expect(container.querySelectorAll('kbd')).toHaveLength(2)
    render(Lockup, {})
    const link = screen.getByRole('link', { name: 'nostr.watch home' })
    // the mark is nine addressable cells; the wordmark is pixel runs from the approved grid
    expect(link.querySelectorAll('.mark rect[data-cell]')).toHaveLength(9)
    expect(link.querySelectorAll('.wordmark .lit rect').length).toBeGreaterThan(40)
    expect(link.querySelector('.wordmark')?.getAttribute('viewBox')).toBe('0 0 61 7')
  })
})

describe('disclosure', () => {
  it('Collapsible and Tooltip render accessible structure', () => {
    const { container } = render(Slot, { is: Collapsible, summary: 'location', text: 'why' })
    expect(container.querySelector('details summary')?.textContent).toBe('location')
    render(TipHost)
    expect(screen.getByRole('tooltip').textContent).toBe('copied')
  })
  it('Popover toggles, closes on Escape and when focus leaves; Drawer closes on Escape, scrim and button', async () => {
    const { container } = render(PopHost, { drawer: true })
    const trigger = screen.getByRole('button', { name: 'via nip-66' })
    await fireEvent.click(trigger)
    expect(screen.getByRole('dialog', { name: 'sources' })).toBeTruthy()
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    await fireEvent.keyDown(trigger, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'sources' })).toBeNull()
    await fireEvent.click(trigger)
    await fireEvent.focusOut(trigger, { relatedTarget: container.querySelector('#outside') })
    expect(screen.queryByRole('dialog', { name: 'sources' })).toBeNull()

    const drawer = screen.getByRole('dialog', { name: 'preferences' })
    await fireEvent.keyDown(drawer, { key: 'Escape' })
    expect(container.querySelector('#dstate')?.textContent).toBe('closed')
  })
  it('Drawer closes from its button and scrim', async () => {
    const one = render(PopHost, { drawer: true })
    await fireEvent.click(one.getByRole('button', { name: 'close' }))
    expect(one.container.querySelector('#dstate')?.textContent).toBe('closed')
    one.unmount()
    const two = render(PopHost, { drawer: true })
    await fireEvent.click(two.container.querySelector('.drawer-scrim')!)
    expect(two.container.querySelector('#dstate')?.textContent).toBe('closed')
  })
})
