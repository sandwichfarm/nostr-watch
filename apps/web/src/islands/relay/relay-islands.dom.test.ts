import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte'

vi.mock('applesauce-core/helpers/event', async (orig) => ({
  ...(await orig<object>()),
  verifyEvent: (e: { id?: string }) => e.id !== 'bad',
}))
const fetchInfo = vi.fn()
vi.mock('../../security/nip11-fetch', () => ({ fetchRelayInformation: (...a: unknown[]) => fetchInfo(...a) }))
const rt: { pool: Record<string, unknown>; eventStore: { add: () => void } } = {
  pool: {},
  eventStore: { add: () => {} },
}
vi.mock('../../runtime/store.ts', () => ({ getRuntime: () => rt }))

import Nip11Live from './Nip11Live.svelte'
import Audit from './Audit.svelte'
import Checks from './Checks.svelte'
import FallbackLive, { forgetLookups } from './FallbackLive.svelte'
import GeoEmpty from './GeoEmpty.svelte'
import { prefs } from '../../prefs'
import { recorded } from './audit-recorded.ts'
import { installRelayIslands, mountRelayIslands, parseKnown, unmountRelayIslands } from './mount'
import { installRelayHead, onCopyClick, refreshAgo } from '../../layouts/relay-head'

type Sink = { next: (e: unknown) => void; complete?: () => void; error?: (e: unknown) => void }

/** A Worker stand-in: records posts and lets the test answer. */
class FakeWorker {
  static last: FakeWorker | null = null
  posted: unknown[] = []
  terminated = false
  onmessage: ((e: { data: unknown }) => void) | null = null
  onerror: (() => void) | null = null
  constructor() {
    FakeWorker.last = this
  }
  postMessage(m: unknown) {
    this.posted.push(m)
  }
  terminate() {
    this.terminated = true
  }
  emit(data: unknown) {
    this.onmessage?.({ data })
  }
}

beforeAll(() => {
  vi.stubGlobal('Worker', FakeWorker)
  globalThis.CSS ??= {} as typeof CSS
  globalThis.CSS.escape ??= (s: string) => s
  Element.prototype.scrollIntoView ??= () => {}
})
afterEach(() => cleanup())

const known = {
  name: 'cfrelay',
  description: 'A relay.',
  contact: null,
  software: 'https://github.com/x/cfrelay',
  version: '0.0.4',
  nips: [1, 11],
}
const A = 'a'.repeat(64)
const B = 'b'.repeat(64)

describe('Nip11Live', () => {
  it('shows the snapshot fields without fetching in the static phase', () => {
    const { container } = render(Nip11Live, {
      url: 'wss://r.example/',
      known,
      requirements: { auth: true, payment: false, pow: false },
      phase: 'static',
    })
    expect(fetchInfo).not.toHaveBeenCalled()
    expect(container.querySelector('[data-phase]')?.getAttribute('data-phase')).toBe('static')
    expect(container.textContent).toContain('cfrelay')
    expect(container.querySelectorAll('.json-view .jl').length).toBeGreaterThan(3)
  })

  it('fetches, validates in a worker and pins issues to document lines', async () => {
    fetchInfo.mockResolvedValueOnce({
      name: 'live',
      supported_nips: [1, 42],
      limitation: { auth_required: true, max_message_length: 1000 },
      relay_countries: ['DE'],
      software: 'javascript:alert(1)',
    })
    const { container } = render(Nip11Live, { url: 'wss://r.example/', known })
    await waitFor(() =>
      expect(container.querySelector('[data-phase]')?.getAttribute('data-phase')).toBe('ready'),
    )
    expect(container.textContent).toContain('max_message_length')
    const w = FakeWorker.last!
    w.emit({
      id: 1,
      view: {
        valid: false,
        issues: [
          { pointer: '/name', message: 'bad name', level: 'error' },
          { pointer: '/software', message: 'odd', level: 'warning' },
        ],
      },
    })
    await waitFor(() => expect(container.querySelector('.issue.err')).not.toBeNull())
    expect(w.terminated).toBe(true)
    const show = container.querySelector<HTMLButtonElement>('.issue button')!
    await fireEvent.click(show)
    expect(container.querySelector('a[href^="javascript"]')).toBeNull() // shown as text, never linked
  })

  it('says so when the document cannot be fetched', async () => {
    fetchInfo.mockRejectedValueOnce(new Error('blocked'))
    const { container } = render(Nip11Live, { url: 'wss://r.example/', known })
    await waitFor(() =>
      expect(container.querySelector('[data-phase]')?.getAttribute('data-phase')).toBe('unavailable'),
    )
  })
})

describe('Audit', () => {
  const status = (c: Element) => c.querySelector('[data-audit-status]')?.getAttribute('data-audit-status')
  const headline = (c: Element) => c.querySelector('.audit-say h2')?.textContent
  const row = (c: Element, id: string) => c.querySelector<HTMLDetailsElement>(`[data-test$=".${id}"]`)
  afterEach(() => prefs().reset())

  /** Replays a recorded run (fixtures/audit/run.json), up to `until`'s start. */
  function replay(w: FakeWorker, until?: string): void {
    for (const m of recorded()) {
      if (until && m.type === 'test:start' && m.test === until) return
      w.emit(m)
    }
  }

  it('ticks each test off as it runs, then opens one to its evidence', async () => {
    const { container } = render(Audit, { url: 'wss://r.example/', supportedNips: [9, 40, 42, 45, 70] })
    expect(headline(container)).toBe('Not run yet')
    await fireEvent.click(screen.getByRole('button', { name: 'run audit' }))
    const w = FakeWorker.last!
    expect(w.posted[0]).toEqual({
      type: 'start',
      url: 'wss://r.example/',
      suites: [42, 1, 9, 11, 40, 45, 70],
    })
    expect(headline(container)).toBe('Connecting to r.example')
    replay(w, 'FilterKinds')
    await waitFor(() => expect(headline(container)).toBe('Testing 17 of 43'))
    w.emit({ type: 'test:start', suite: 'Nip01', test: 'FilterKinds' })
    await waitFor(() => expect(container.querySelector('.bnow')?.textContent).toContain('requested kinds'))
    expect(container.querySelectorAll('.cell.r-now')).toHaveLength(1)
    expect(row(container, 'EventValidation')?.classList.contains('r-pass')).toBe(true)
    expect(row(container, 'FilterInclusiveRange')?.classList.contains('r-fail')).toBe(true)
    expect(row(container, 'ChildPath')?.classList.contains('r-skip')).toBe(true)
    expect(container.querySelector('.audit-log')?.textContent).toContain('FilterInclusiveRange: fail')
    await fireEvent.click(screen.getByRole('button', { name: /exactly at since and until: failed/ }))
    await waitFor(() => expect(row(container, 'FilterInclusiveRange')?.open).toBe(true))
    expect(row(container, 'FilterInclusiveRange')?.textContent).toContain('until is inclusive')
    await fireEvent.click(screen.getByRole('button', { name: 'stop' }))
    expect(w.terminated).toBe(true)
    expect(status(container)).toBe('cancelled')
  })

  it('finishes with nothing left waiting, filters, reruns one suite and copies a report', async () => {
    const writeText = vi.fn((_: string) => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const { container } = render(Audit, { url: 'wss://r.example/', supportedNips: [9, 40, 42, 45, 70] })
    await fireEvent.click(screen.getByRole('button', { name: 'run audit' }))
    replay(FakeWorker.last!)
    await waitFor(() => expect(status(container)).toBe('completed'))
    expect(headline(container)).toBe('22 of 34 tests passed')
    expect(container.querySelectorAll('.audit-row.r-wait, .cell.r-now')).toHaveLength(0)
    await fireEvent.click(screen.getByRole('button', { name: 'skipped' }))
    expect(row(container, 'EventValidation')).toBeNull()
    expect(row(container, 'ChildPath')).not.toBeNull()
    await fireEvent.click(screen.getByRole('button', { name: 'copy report' }))
    expect(writeText.mock.calls[0]![0]).toContain(
      '- FAIL: Returns the newest events first (FilterLimitOrder)',
    )
    await fireEvent.click(screen.getByRole('button', { name: 'all' }))
    await fireEvent.click(screen.getByRole('button', { name: 'run again NIP-45' }))
    expect(FakeWorker.last!.posted[0]).toMatchObject({ suites: [45] })
    expect(container.querySelectorAll('.cells .r-wait')).toHaveLength(1) // the other suites keep their results
  })

  it('says a relay that can not be reached was not tested, and survives a dead worker', async () => {
    const { container } = render(Audit, { url: 'wss://r.example/' })
    await fireEvent.click(screen.getByRole('button', { name: 'run audit' }))
    FakeWorker.last!.emit({ type: 'unreachable' })
    await waitFor(() => expect(headline(container)).toBe("Couldn't connect to r.example"))
    expect(container.querySelector('.audit-board')).toBeNull()
    await fireEvent.click(screen.getByRole('button', { name: 'try again' }))
    FakeWorker.last!.onerror?.()
    await waitFor(() => expect(headline(container)).toBe('The audit stopped early'))
    expect(status(container)).toBe('error')
  })

  it('switches between the three layouts mid-run and remembers the choice', async () => {
    const { container, unmount } = render(Audit, { url: 'wss://r.example/', supportedNips: [42] })
    expect(container.querySelector('.audit-board')).not.toBeNull()
    await fireEvent.click(screen.getByRole('button', { name: 'run audit' }))
    replay(FakeWorker.last!, 'FilterKinds')
    await fireEvent.click(screen.getByRole('button', { name: 'conversation' }))
    expect(container.querySelector('.audit-talk .turn.r-fail .answer')?.textContent).toContain('no')
    expect(status(container)).toBe('running')
    await fireEvent.click(screen.getByRole('button', { name: 'cards' }))
    expect(container.querySelectorAll('.audit-cards .panel').length).toBeGreaterThan(2)
    expect(prefs().get('appearance.auditView')).toBe('cards')
    unmount()
    const next = render(Audit, { url: 'wss://other.example/' })
    await waitFor(() => expect(next.container.querySelector('.audit-cards')).not.toBeNull())
  })

  it('a layout pressed before the island mounted is applied, and starts no audit', async () => {
    document.body.innerHTML = `<div data-audit-island data-relay="wss://r.example/" data-nips="1" data-queued-click="conversation"></div>`
    FakeWorker.last = null
    mountRelayIslands()
    await waitFor(() => expect(document.querySelector('.audit-talk')).not.toBeNull())
    expect(FakeWorker.last).toBeNull()
    document.body.innerHTML = ''
    unmountRelayIslands()
  })
})

describe('Checks', () => {
  const rows = [
    { monitor: A, name: 'sydney', href: '/monitors/a/', open: 80, read: 200, write: null, at: 1000 },
    { monitor: B, name: 'seoul', href: '/monitors/b/', open: 60, read: null, write: null, at: 900 },
  ]

  it('sorts on demand, expands a row and merges live reports', async () => {
    let sink: Sink = { next: () => {} }
    const unsubscribe = vi.fn()
    rt.pool.subscription = vi.fn(() => ({ subscribe: (s: Sink) => ((sink = s), { unsubscribe }) }))
    const { container, unmount } = render(Checks, {
      url: 'wss://r.example/',
      network: 'clearnet',
      initial: rows,
      relays: ['wss://m.example'],
      now: 1000_000,
    })
    const names = () => [...container.querySelectorAll('tbody tr[data-monitor]')].map((r) => r.textContent)
    expect(names()[0]).toContain('sydney')
    await fireEvent.click(screen.getByRole('button', { name: /^open/ }))
    expect(names()[0]).toContain('seoul')
    expect(container.querySelector('th[aria-sort]')?.getAttribute('aria-sort')).toBe('ascending')
    await fireEvent.click(screen.getByRole('button', { name: /^open/ }))
    expect(container.querySelector('th[aria-sort]')?.getAttribute('aria-sort')).toBe('descending')
    const tr = container.querySelector<HTMLElement>(`tr[data-monitor="${B}"]`)!
    await fireEvent.click(tr)
    const raw = () => container.querySelector<HTMLElement>(`tr[data-monitor="${B}"] + tr.raw-row`)!
    expect(raw().hidden).toBe(false)
    expect(raw().textContent).toContain('"n"')
    await fireEvent.keyDown(tr, { key: 'Enter' })
    expect(raw().hidden).toBe(true)
    await fireEvent.keyDown(tr, { key: 'x' })
    sink.next({
      id: 'live',
      sig: '',
      pubkey: A,
      kind: 30166,
      created_at: 2000,
      content: '',
      tags: [
        ['d', 'wss://r.example/'],
        ['rtt-open', '41'],
      ],
    })
    await waitFor(() => expect(container.textContent).toContain('41'))
    unmount()
    expect(unsubscribe).toHaveBeenCalled()
  })

  it('stays static without live relays', () => {
    const { container } = render(Checks, { url: 'wss://r.example/', initial: rows, relays: [] })
    expect(container.querySelectorAll('tbody tr[data-monitor]')).toHaveLength(2)
  })
})

describe('FallbackLive', () => {
  const at = (path: string) => history.replaceState(null, '', path)
  const request = (events: unknown[]) =>
    (rt.pool.request = vi.fn(() => ({
      subscribe: (s: Sink) => {
        for (const e of events) s.next(e)
        s.complete?.()
        return { unsubscribe: () => {} }
      },
    })))

  const now = () => Math.floor(Date.now() / 1000)
  const reports = () => [
    {
      id: 'm1',
      sig: '',
      pubkey: A,
      kind: 10166,
      created_at: now() - 90,
      content: '',
      tags: [['frequency', '3600']],
    },
    {
      id: 'e1',
      sig: '',
      pubkey: A,
      kind: 30166,
      created_at: now() - 60,
      content: '',
      tags: [
        ['d', 'wss://example.com/'],
        ['rtt-open', '120'],
        ['N', '1'],
      ],
    },
  ]
  const HIDDEN = /snapshot|fallback|prerendered|noindex/i

  it('looks a ?url= relay up live and reads like any other relay page', async () => {
    forgetLookups()
    at('/relays/_/?url=wss%3A%2F%2FExample.COM%2F')
    document.title = 'Relay · nostr.watch'
    request(reports())
    const onnone = vi.fn()
    const { container } = render(FallbackLive, { live: 'wss://m.example', monitors: A, onnone })
    await waitFor(() => expect(container.querySelector('[data-phase="complete"]')).not.toBeNull())
    expect(location.pathname + location.search).toBe('/relays/wss/example.com/')
    expect(container.querySelector('code')?.textContent).toBe('wss://example.com/')
    expect(container.querySelector('.hero-facts')?.textContent).toContain('online')
    expect(container.textContent).toContain('reported by 1 of 1 monitors')
    expect(container.querySelector('.crumb')?.textContent).not.toContain('_')
    // open has one reading and read none: no line for either, and no invented value
    const tiles = [...container.querySelectorAll('.vitals > .tile')].map((t) => t.textContent)
    expect(tiles[0]).toContain('120')
    expect(tiles[1]).toContain('—')
    expect(container.querySelector('.vitals svg.spark')).toBeNull()
    expect(container.textContent).not.toMatch(HIDDEN)
    expect(document.title).toBe('wss://example.com/ · nostr.watch')
    expect(onnone).not.toHaveBeenCalled()
  })

  it('opens the tab its address names, from the answer already read', async () => {
    const asked = (rt.pool.request = vi.fn())
    at('/relays/wss/example.com/checks/')
    const { container } = render(FallbackLive, { live: 'wss://m.example' })
    await waitFor(() => expect(container.querySelector('[data-relay-tab="checks"]')).not.toBeNull())
    expect(container.querySelectorAll('tbody tr[data-monitor]')).toHaveLength(1)
    expect(asked).not.toHaveBeenCalled()
  })

  it('says so when nothing reported it, and refuses bad targets', async () => {
    forgetLookups()
    request([])
    for (const live of ['wss://m.example', '']) {
      at('/relays/wss/nobody.example/')
      const onnone = vi.fn()
      const v = render(FallbackLive, { live, onnone })
      await waitFor(() => expect(onnone).toHaveBeenCalledOnce())
      expect(v.container.textContent).not.toMatch(HIDDEN)
      v.unmount()
    }
    for (const [path, want] of [
      ['/relays/_/?url=wss%3A%2F%2F192.168.0.10%2F', 'blocked'],
      ['/relays/_/?relay=javascript:alert(1)', 'missing'],
    ] as const) {
      at(path)
      const v = render(FallbackLive, {})
      await waitFor(() =>
        expect(v.container.querySelector('[data-fallback]')?.getAttribute('data-fallback')).toBe(want),
      )
      expect(v.container.querySelector('.empty .px-h2')).not.toBeNull()
      v.unmount()
    }
  })
})

describe('GeoEmpty', () => {
  it('explains why locations are missing', () => {
    const { container } = render(GeoEmpty, { points: [null, { lat: 1, lon: 2 }], noun: 'monitors' })
    expect(container.querySelector('details[data-geo]')).not.toBeNull()
    expect(container.querySelector('.geo-why')?.textContent?.length).toBeGreaterThan(20)
  })
})

describe('mounting', () => {
  it('parses data-known defensively', () => {
    expect(parseKnown('not json')).toEqual({
      known: { name: null, description: null, contact: null, software: null, version: null, nips: [] },
      requirements: null,
    })
    expect(parseKnown('[1]').requirements).toBeNull()
    const k = parseKnown(
      JSON.stringify({ ...known, nips: [1, 'x', 11], requirements: { auth: true, pow: 'yes' } }),
    )
    expect(k.known.nips).toEqual([1, 11])
    expect(k.requirements).toEqual({ auth: true, payment: false, pow: false })
  })

  it('mounts each island once, skips bad urls and unmounts detached ones', () => {
    history.replaceState(null, '', '/relays/_/')
    rt.pool.subscription = vi.fn(() => ({ subscribe: () => ({ unsubscribe: () => {} }) }))
    document.body.innerHTML = `
      <div data-audit-island data-relay="wss://r.example/" data-nips="1,42"></div>
      <div data-audit-island data-relay="https://nope"></div>
      <div data-nip11-island data-relay="wss://r.example/" data-known='{"name":"x"}'></div>
      <div data-nip11-island data-relay="javascript:x"></div>
      <div data-checks-island data-relay="wss://r.example/" data-network="Bad Net" data-live="wss://m.example" data-checks="[]"></div>
      <div data-checks-island data-relay="nope"></div>
      <div data-fallback-live data-live=""></div>`
    fetchInfo.mockRejectedValue(new Error('offline'))
    expect(mountRelayIslands()).toBe(4)
    expect(mountRelayIslands()).toBe(0)
    expect(document.querySelector<HTMLElement>('[data-checks-island]')!.dataset.checksLive).toBe('on')
    document.body.innerHTML = ''
    unmountRelayIslands()
    installRelayIslands()
    document.dispatchEvent(new Event('astro:before-swap'))
    document.dispatchEvent(new Event('astro:page-load'))
    fetchInfo.mockReset()
  })

  it('a "run audit" pressed before the island mounted starts the audit when it mounts (never a dead click)', async () => {
    document.body.innerHTML = `<div data-audit-island data-relay="wss://r.example/" data-nips="1" data-queued-click="1"></div>`
    FakeWorker.last = null
    expect(mountRelayIslands()).toBe(1)
    const host = document.querySelector<HTMLElement>('[data-audit-island]')!
    expect(host.hasAttribute('data-hydrated')).toBe(true)
    expect(host.dataset.queuedClick).toBeUndefined()
    await waitFor(() =>
      expect(host.querySelector('[data-audit-status]')?.getAttribute('data-audit-status')).toBe('running'),
    )
    expect(FakeWorker.last).not.toBeNull()
    document.body.innerHTML = ''
    unmountRelayIslands()
  })
})

describe('relay head', () => {
  it('re-reads relative times and copies the url', async () => {
    vi.useFakeTimers()
    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    document.body.innerHTML = `
      <time data-ago datetime="2026-01-01T00:00:00.000Z">old</time><time data-ago datetime="nope">keep</time>
      <button class="copy" data-copy="wss://r.example/"><svg></svg>copy</button>
      <button class="copy" data-copy="x"><span>icon only</span></button>
      <button class="copy" data-copy="npub1x"><svg></svg>copy npub</button>`
    refreshAgo(document, Date.parse('2026-01-01T02:00:00Z'))
    const times = document.querySelectorAll('time')
    expect(times[0]!.textContent).toBe('2h ago')
    expect(times[1]!.textContent).toBe('keep')
    installRelayHead()
    installRelayHead()
    const [btn, other, npub] = document.querySelectorAll<HTMLButtonElement>('button.copy')
    btn!.click()
    expect(writeText).toHaveBeenCalledWith('wss://r.example/')
    expect(btn!.textContent).toBe('copied')
    vi.advanceTimersByTime(1700)
    expect(btn!.textContent).toBe('copy')
    other!.click()
    expect(other!.textContent).toBe('icon only')
    // a button with its own words gets them back, even when clicked again while it says "copied"
    npub!.click()
    expect(writeText).toHaveBeenLastCalledWith('npub1x')
    npub!.click()
    expect(npub!.textContent).toBe('copied')
    vi.advanceTimersByTime(1700)
    expect(npub!.textContent).toBe('copy npub')
    onCopyClick(new Event('click'))
    document.dispatchEvent(new Event('astro:page-load'))
    vi.useRealTimers()
  })
})
