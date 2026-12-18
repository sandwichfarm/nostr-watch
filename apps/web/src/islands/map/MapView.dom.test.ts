import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import MapView, { type Mark } from './MapView.svelte'
import MonitorMap from './MonitorMap.svelte'
import { project, type MapPoint } from './model.ts'

const mark = (title: string, cls = 'online', shape: Mark['shape'] = 'dot'): Mark => ({
  cls,
  color: null,
  href: `/relays/wss/${title}/`,
  title,
  lines: [`${cls} line`],
  shape,
})
const at = (id: string, lat: number, lon: number, seen = false, cls = 'online'): MapPoint<Mark> => ({
  id,
  xy: project([lat, lon]),
  kind: 'relay',
  seen,
  data: mark(id, cls),
})
// Berlin and Potsdam group at the world view; two relays share one place in New York; Tokyo stands alone
const POINTS = [
  at('berlin', 52.52, 13.4, true),
  at('potsdam', 52.39, 13.06, false, 'stale'),
  at('ny1', 40.7, -74),
  at('ny2', 40.7, -74, false, 'offline'),
  at('tokyo', 35.68, 139.69),
]
const props = (points = POINTS) => ({
  points,
  label: 'test map',
  nouns: { relay: ['relay', 'relays'] as [string, string] },
  order: ['online', 'stale', 'offline'],
  seenLabel: 'seen live',
  testid: 'tmap',
})
const host = (c: HTMLElement) => c.querySelector<HTMLElement>('[data-testid="tmap"]')!
const marks = (c: HTMLElement) => [...c.querySelectorAll<SVGElement>('[data-cells] [data-mark]')]
const byLabel = (c: HTMLElement, re: RegExp) =>
  marks(c).find((m) => re.test(m.getAttribute('aria-label') ?? ''))!

describe('MapView', () => {
  it('groups, labels and rings the markers, with one tab stop', () => {
    const { container } = render(MapView, props())
    const ms = marks(container)
    expect(ms).toHaveLength(3)
    expect(ms.filter((m) => m.getAttribute('tabindex') === '0')).toHaveLength(1)
    const eu = byLabel(container, /^2 relays/)
    expect(eu.getAttribute('aria-label')).toBe('2 relays, 1 online · 1 stale, 1 seen live')
    expect(eu.getAttribute('role')).toBe('button')
    expect(eu.classList.contains('seen')).toBe(true)
    expect(eu.querySelector('.ring')).not.toBeNull()
    const tokyo = byLabel(container, /^tokyo/)
    expect(tokyo.tagName.toLowerCase()).toBe('a')
    expect(tokyo.getAttribute('href')).toBe('/relays/wss/tokyo/')
    expect(tokyo.querySelector('.ring')).toBeNull()
    expect(container.querySelector('svg')!.getAttribute('role')).toBe('group')
  })

  it('shows a tooltip on focus and hover, described by it, and hides it on Escape and blur', async () => {
    const { container } = render(MapView, props())
    const tokyo = byLabel(container, /^tokyo/)
    await fireEvent.focus(tokyo)
    const tip = container.querySelector('[role="tooltip"]')!
    expect(tip.textContent).toContain('tokyo')
    expect(tip.textContent).toContain('click or press enter to open')
    expect(tokyo.getAttribute('aria-describedby')).toBe(tip.id)
    expect(tokyo.getAttribute('tabindex')).toBe('0')
    await fireEvent.keyDown(tokyo, { key: 'Escape' })
    expect(container.querySelector('[role="tooltip"]')).toBeNull()
    const eu = byLabel(container, /^2 relays/)
    await fireEvent.pointerEnter(eu)
    expect(container.querySelector('[role="tooltip"]')!.textContent).toContain(
      'click or press enter to zoom in',
    )
    await fireEvent.pointerLeave(eu)
    expect(container.querySelector('[role="tooltip"]')).toBeNull()
    await fireEvent.focus(eu)
    await fireEvent.blur(eu)
    expect(container.querySelector('[role="tooltip"]')).toBeNull()
  })

  it('moves between markers with the arrows and pans when none lies that way', async () => {
    const { container } = render(MapView, props())
    const ny = byLabel(container, /^2 relays, 1 online · 1 offline/)
    ny.focus()
    await fireEvent.keyDown(ny, { key: 'ArrowRight' })
    await tick()
    await tick()
    expect(document.activeElement?.getAttribute('aria-label')).toMatch(/^2 relays, 1 online · 1 stale/)
    // nothing further up from Berlin: the view pans (clamped at the world's edge at zoom 1)
    await fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
    expect(host(container).dataset.zoom).toBe('1.00')
  })

  it('zooms with keys, buttons and the wheel, splits groups, and resets', async () => {
    const { container, getByRole } = render(MapView, props())
    const eu = byLabel(container, /^2 relays, 1 online · 1 stale/)
    eu.focus()
    await fireEvent.keyDown(eu, { key: '+' })
    expect(host(container).dataset.zoom).toBe('2.00')
    await tick()
    await tick()
    // focus stays on a marker after the zoom
    expect(document.activeElement?.hasAttribute('data-mark')).toBe(true)
    await fireEvent.keyDown(document.activeElement!, { key: '-' })
    expect(host(container).dataset.zoom).toBe('1.00')
    // Enter on a group zooms in until it splits
    const g = byLabel(container, /^2 relays, 1 online · 1 stale/)
    await fireEvent.keyDown(g, { key: 'Enter' })
    await tick()
    expect(Number(host(container).dataset.level)).toBeGreaterThan(0)
    await tick()
    await tick()
    await fireEvent.keyDown(document.activeElement!, { key: '0' })
    expect(host(container).dataset.zoom).toBe('1.00')
    await fireEvent.click(getByRole('button', { name: 'zoom in' }))
    expect(host(container).dataset.zoom).toBe('2.00')
    await fireEvent.click(getByRole('button', { name: 'zoom out' }))
    expect(host(container).dataset.zoom).toBe('1.00')
    expect((getByRole('button', { name: 'reset the view' }) as HTMLButtonElement).disabled).toBe(true)
    const svg = container.querySelector('svg')!
    svg.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, cancelable: true }))
    flushSync()
    expect(Number(host(container).dataset.zoom)).toBeGreaterThan(1)
    await fireEvent.click(getByRole('button', { name: 'reset the view' }))
    await fireEvent.dblClick(svg)
    expect(host(container).dataset.zoom).toBe('2.00')
    // a drag pans, and the click that ends it does nothing
    await fireEvent.pointerDown(svg, { button: 0, clientX: 100, clientY: 100, pointerType: 'mouse' })
    await fireEvent.pointerMove(svg, { clientX: 160, clientY: 120 })
    await fireEvent.pointerUp(svg, { clientX: 160, clientY: 120 })
    await fireEvent.click(svg)
    expect(host(container).dataset.zoom).toBe('2.00')
  })

  it('lists the relays that share one place, and closes the list back to the marker', async () => {
    const { container } = render(MapView, props())
    const ny = byLabel(container, /^2 relays, 1 online · 1 offline/)
    await fireEvent.pointerEnter(ny)
    expect(container.querySelector('[role="tooltip"]')!.textContent).toContain('list them')
    await fireEvent.click(ny)
    await tick()
    const dialog = container.querySelector('[role="dialog"]')!
    expect(dialog.getAttribute('aria-label')).toBe('2 relays at this place')
    expect([...dialog.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
      '/relays/wss/ny1/',
      '/relays/wss/ny2/',
    ])
    await fireEvent.keyDown(dialog, { key: 'Escape' })
    await tick()
    await tick()
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement?.getAttribute('aria-label')).toMatch(/^2 relays, 1 online · 1 offline/)
    // Space opens it too; the close button closes it
    await fireEvent.keyDown(document.activeElement!, { key: ' ' })
    await tick()
    await fireEvent.click(container.querySelector('[aria-label="close the list"]')!)
    expect(container.querySelector('[role="dialog"]')).toBeNull()
  })

  it('pings a marker whose report just arrived, then settles', async () => {
    vi.useFakeTimers()
    try {
      const { container, rerender } = render(MapView, props())
      expect(container.querySelector('.fresh')).toBeNull()
      await rerender(props(POINTS.map((p) => (p.id === 'tokyo' ? { ...p, seen: true } : p))))
      const tokyo = byLabel(container, /^tokyo/)
      expect(tokyo.classList.contains('fresh')).toBe(true)
      expect(tokyo.getAttribute('aria-label')).toContain('seen live')
      await vi.advanceTimersByTimeAsync(1700)
      expect(container.querySelector('.fresh')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('MonitorMap', () => {
  it('draws located monitors as squares coloured by schedule, ringing the active ones', () => {
    const now = 1_800_000_000
    const m = (pubkey: string, geo: [number, number] | null, lastReport: number | null) => ({
      pubkey,
      name: pubkey,
      path: `/monitors/${pubkey}/`,
      frequency: 3600,
      relaysSeen: 3,
      lastReport,
      geo,
    })
    const { container } = render(MonitorMap, {
      rows: [
        m('a'.repeat(64), [10, 10], now - 60),
        m('b'.repeat(64), [-30, 100], null),
        m('c'.repeat(64), null, now),
      ],
      at: now,
      used: new Set(['a'.repeat(64)]),
    })
    const root = container.querySelector('[data-testid="monitors-map"]')!
    expect(root.classList.contains('by-state')).toBe(true)
    const ms = [...container.querySelectorAll('[data-mark]')]
    expect(ms).toHaveLength(2)
    const on = ms.find((x) => x.classList.contains('online'))!
    expect(on.classList.contains('seen')).toBe(true)
    expect(on.getAttribute('aria-label')).toContain('on schedule')
    expect(on.getAttribute('aria-label')).toContain('in use for live data')
    expect(on.getAttribute('aria-label')).toContain('active')
    expect(ms.find((x) => x.classList.contains('dead'))!.classList.contains('seen')).toBe(false)
  })
})
