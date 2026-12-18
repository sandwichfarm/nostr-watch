import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { eventTime, installSources, paintHealth, paintSources, probeNip66 } from './sources-page.ts'
import { createHealthLog, _resetHealthLog } from '../sources/health-log.ts'
import { prefs, _resetShared } from '../prefs/store.ts'

// the server-rendered parts sources-page.ts repaints (src/pages/sources/index.astro)
const PAGE = `<div data-sources-page>
  <div class="panel src-card live" data-src="nip66"><div class="panel-head"><span class="src"><i class="dot live"></i></span><h2>nip-66</h2><span class="end" data-src-state></span></div>
    <dl class="kv"><dt>monitors</dt><dd>47 announced · <span data-in-use>8</span> in use (auto)</dd>
    <dt>last event</dt><dd><time datetime="2026-12-17T10:00:00.000Z" data-ago data-last-event>10:00:00 utc</time></dd></dl></div>
  <div class="panel src-card live" data-src="rest"><div class="panel-head"><span class="src"><i class="dot live"></i></span><span class="end" data-src-state></span></div>
    <dl class="kv"><dt>last ok</dt><dd data-health="last">—</dd><dt>p50</dt><dd data-health="p50">—</dd></dl></div>
  <div class="panel src-card live" data-src="cvm"><div class="panel-head"><span class="src"><i class="dot live"></i></span><span class="end" data-src-state></span></div></div>
  <table data-matrix><thead><tr><th>capability</th><th data-col></th><th data-col></th><th data-col></th><th>snapshot</th></tr></thead>
  <tbody><tr data-cap="relays.list" data-can="nip66,rest,cvm" data-snapshot="true"><td></td><td data-cell></td><td data-cell></td><td data-cell></td><td data-snap></td></tr>
  <tr data-cap="relays.live" data-can="nip66" data-snapshot="false"><td></td><td data-cell></td><td data-cell></td><td data-cell></td><td data-snap></td></tr></tbody></table>
  <b data-order></b><a href="/preferences/#group-data" data-open-prefs>change in preferences</a>
  <div class="livefeed" data-src-events><div class="ev"><span class="muted">—</span><span class="faint">—</span><span class="muted">no source events yet</span></div></div>
</div>`

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  _resetShared()
  _resetHealthLog()
  document.body.innerHTML = PAGE
})
afterEach(() => {
  document.body.replaceChildren()
  _resetShared()
})

const $ = (s: string) => document.querySelector<HTMLElement>(s)!
const cells = (cap: string) =>
  [
    ...document.querySelectorAll(`tr[data-cap="${cap}"] td[data-cell], tr[data-cap="${cap}"] td[data-snap]`),
  ].map((td) => td.textContent)

describe('sources page', () => {
  it('counts the automatic selection: the defaults topped up to monitors.minActive', () => {
    const card = $('[data-src="nip66"]')
    card.dataset.monitors = ['a', 'b'].map((c) => c.repeat(64)).join(',')
    card.dataset.monitorFill = `1:${'c'.repeat(64)},${'d'.repeat(64)}`
    const at = Date.parse('2026-12-17T12:00:00Z')
    paintSources($('[data-sources-page]'), prefs(), at) // default floor 3: 2 defaults (1 active) + 2
    expect($('[data-in-use]').parentElement!.textContent).toBe('47 announced · 4 in use (auto)')
    prefs().set('monitors.minActive', 1)
    paintSources($('[data-sources-page]'), prefs(), at)
    expect($('[data-in-use]').parentElement!.textContent).toBe('47 announced · 2 in use (auto)')
  })
  it('paints the defaults: the first source serves, the order, the matrix, the monitors in use', () => {
    paintSources($('[data-sources-page]'), prefs(), Date.parse('2026-12-17T12:00:00Z'))
    expect($('[data-src="rest"] [data-src-state]').textContent).toBe('serving')
    expect($('[data-src="nip66"] [data-src-state]').textContent).toBe('live')
    expect($('[data-order]').textContent).toBe('api › cvm › nip-66')
    expect([...document.querySelectorAll('th[data-col]')].map((t) => t.textContent)).toEqual([
      'api',
      'cvm',
      'nip-66',
    ])
    expect(cells('relays.list')).toEqual(['✓ serving', '›', '›', '›'])
    expect(cells('relays.live')).toEqual(['—', '—', '✓ serving', '—'])
    expect($('[data-in-use]').parentElement!.textContent).toBe('47 announced · 8 in use (auto)')
    expect($('time[data-ago]').textContent).toBe('2h ago')
  })
  it('follows the store: a disabled source, a new order, a custom monitor selection', () => {
    expect(installSources(document, { probe: () => () => {} })).toBe(true)
    prefs().set('sources.enabled', ['rest', 'cvm'])
    prefs().set('sources.order', ['cvm', 'rest', 'nip66'])
    prefs().set('monitors.selected', ['a'.repeat(64), 'b'.repeat(64)])
    expect($('[data-src="nip66"]').classList.contains('off')).toBe(true)
    expect($('[data-src="nip66"] .dot').className).toBe('dot off')
    expect($('[data-src="nip66"] [data-src-state]').textContent).toBe('disabled')
    expect($('[data-src="cvm"] [data-src-state]').textContent).toBe('serving')
    expect($('[data-order]').textContent).toBe('cvm › api › nip-66')
    expect(cells('relays.list')).toEqual(['✓ serving', '›', 'off', '›'])
    expect(cells('relays.live')).toEqual(['—', '—', 'off', '—'])
    expect($('[data-in-use]').parentElement!.textContent).toBe('47 announced · 2 in use (custom)')
    prefs().set('monitors.selected', [])
    expect($('[data-in-use]').parentElement!.textContent).toBe('47 announced · 8 in use (auto)')
  })
  it('"change in preferences" opens the drawer on the data group; modified clicks follow the link', async () => {
    installSources()
    const a = $('[data-open-prefs]')
    const plain = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
    a.dispatchEvent(plain)
    expect(plain.defaultPrevented).toBe(true)
    await vi.waitFor(() => expect(document.querySelector('aside.drawer[role="dialog"]')).not.toBeNull())
    expect(document.querySelector('.scrim')).not.toBeNull()
    await vi.waitFor(() =>
      expect(document.querySelector('aside.drawer .pref-group')?.getAttribute('data-group')).toBe('data'),
    )
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(document.querySelector('aside.drawer')).toBeNull()
    expect(document.querySelector('.scrim')).toBeNull()
    const meta = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, metaKey: true })
    a.addEventListener('click', (e) => e.preventDefault(), { once: true }) // jsdom: don't navigate
    a.dispatchEvent(meta)
    expect(document.querySelector('aside.drawer')).toBeNull()
  })
  it('does nothing without the page', () => {
    document.body.replaceChildren()
    expect(installSources()).toBe(false)
  })

  it('paints health: last ok, p50, last event, the feed oldest first, and a source down after a failure', () => {
    const t0 = Date.parse('2026-12-17T12:00:00Z')
    let t = t0
    const log = createHealthLog(null, () => t)
    log.ok('rest', 80, 'ok · 200 · 80 ms')
    t += 1000
    log.ok('rest', 120)
    log.event('nip66')
    log.refreshed('nip66', 2, 3)
    t = t0 + 30_000
    paintSources($('[data-sources-page]'), prefs(), t, log)
    expect($('[data-src="rest"] [data-health="last"]').textContent).toBe('just now')
    expect($('[data-src="rest"] [data-health="p50"]').textContent).toBe('100 ms')
    expect($('time[data-last-event]').getAttribute('datetime')).toBe('2026-12-17T12:00:01.000Z')
    expect($('time[data-last-event]').textContent).toBe('just now')
    const rows = () =>
      [...document.querySelectorAll('[data-src-events] .ev')].map((r) =>
        [...r.children].map((c) => `${c.className}:${c.textContent}`),
      )
    expect(rows()).toEqual([
      ['muted:−0:30', 'ok-text:api', ':ok · 200 · 80 ms'],
      ['muted:−0:29', 'warn-text:nip-66', ':subscription refreshed · 2/3 relays'],
    ])
    // a failure after the last success marks the source down (and moves the serving badge)
    t = t0 + 31_000
    log.fail('nip66', 'no relay answered')
    paintSources($('[data-sources-page]'), prefs(), t, log)
    expect($('[data-src="nip66"]').classList.contains('down')).toBe(true)
    expect($('[data-src="nip66"] [data-src-state]').textContent).toBe('down')
    expect($('[data-src="rest"] [data-src-state]').textContent).toBe('serving')
    expect(rows().at(-1)).toEqual(['muted:−0:00', 'bad-text:nip-66', ':no relay answered'])
    // a failed source with no success shows when and why
    const fresh = createHealthLog(null, () => t)
    fresh.fail('rest', '503')
    paintHealth($('[data-sources-page]'), fresh, t + 60_000)
    expect($('[data-src="rest"] [data-health="last"]').textContent).toBe('1m ago · 503')
    expect($('[data-src="rest"] [data-health="p50"]').textContent).toBe('—')
    // ten minutes on, the feed is back to the build's empty row
    paintHealth($('[data-sources-page]'), fresh, t + 11 * 60_000)
    expect(rows()).toEqual([['muted:—', 'faint:—', 'muted:no source events yet']])
  })
  it('repaints as the record changes, and stops with the page', () => {
    vi.useFakeTimers()
    let t = Date.parse('2026-12-17T12:00:00Z')
    vi.setSystemTime(t)
    const log = createHealthLog(null, () => t)
    const stop = vi.fn()
    expect(installSources(document, { log, probe: () => stop })).toBe(true)
    log.ok('rest', 64)
    expect($('[data-src="rest"] [data-health="p50"]').textContent).toBe('64 ms')
    log.refreshed('nip66', 3, 3)
    t += 5000
    vi.advanceTimersByTime(5000)
    expect(document.querySelector('[data-src-events] .ev span')!.textContent).toBe('−0:05')
    document.dispatchEvent(new Event('astro:before-swap'))
    expect(stop).toHaveBeenCalledOnce()
    vi.useRealTimers()
  })
  it('formats an event time in the visitor’s time style', () => {
    const at = Date.parse('2026-12-17T12:00:00Z')
    expect(eventTime(at, at + 75_000, 'relative')).toBe('−1:15')
    expect(eventTime(at, at, 'utc')).toBe('12:00:00')
  })
  it('opens no probe without a nip-66 card, with nip-66 off, or with live updates off', () => {
    const root = $('[data-sources-page]')
    prefs().set('table.live', false)
    expect(probeNip66(root, prefs())).toBeTypeOf('function')
    prefs().set('table.live', true)
    prefs().set('sources.enabled', ['rest'])
    probeNip66(root, prefs())()
    $('[data-src="nip66"]').remove()
    prefs().set('sources.enabled', ['rest', 'nip66'])
    probeNip66(root, prefs())()
  })
})
