import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installSources, paintSources } from './sources-page.ts'
import { prefs, _resetShared } from '../prefs/store.ts'

// the server-rendered parts sources-page.ts repaints (src/pages/sources/index.astro)
const PAGE = `<div data-sources-page>
  <div class="panel src-card live" data-src="nip66"><div class="panel-head"><span class="src"><i class="dot live"></i></span><h2>nip-66</h2><span class="end" data-src-state></span></div>
    <dl class="kv"><dt>monitors</dt><dd>47 announced · <span data-in-use>8</span> in use (auto)</dd>
    <dt>last event</dt><dd><time datetime="2026-12-17T10:00:00.000Z" data-ago>10:00:00 utc</time></dd></dl></div>
  <div class="panel src-card live" data-src="rest"><div class="panel-head"><span class="src"><i class="dot live"></i></span><span class="end" data-src-state></span></div></div>
  <div class="panel src-card live" data-src="cvm"><div class="panel-head"><span class="src"><i class="dot live"></i></span><span class="end" data-src-state></span></div></div>
  <table data-matrix><thead><tr><th>capability</th><th data-col></th><th data-col></th><th data-col></th><th>snapshot</th></tr></thead>
  <tbody><tr data-cap="relays.list" data-can="nip66,rest,cvm" data-snapshot="true"><td></td><td data-cell></td><td data-cell></td><td data-cell></td><td data-snap></td></tr>
  <tr data-cap="relays.live" data-can="nip66" data-snapshot="false"><td></td><td data-cell></td><td data-cell></td><td data-cell></td><td data-snap></td></tr></tbody></table>
  <b data-order></b><a href="/preferences/#group-data" data-open-prefs>change in preferences</a>
</div>`

beforeEach(() => {
  localStorage.clear()
  _resetShared()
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
  it('paints the defaults: the first source serves, the order, the matrix, the monitors in use', () => {
    paintSources($('[data-sources-page]'), prefs(), Date.parse('2026-12-17T12:00:00Z'))
    expect($('[data-src="nip66"] [data-src-state]').textContent).toBe('serving')
    expect($('[data-src="rest"] [data-src-state]').textContent).toBe('live')
    expect($('[data-order]').textContent).toBe('nip-66 › api › cvm')
    expect([...document.querySelectorAll('th[data-col]')].map((t) => t.textContent)).toEqual([
      'nip-66',
      'api',
      'cvm',
    ])
    expect(cells('relays.list')).toEqual(['✓ serving', '›', '›', '›'])
    expect(cells('relays.live')).toEqual(['✓ serving', '—', '—', '—'])
    expect($('[data-in-use]').parentElement!.textContent).toBe('47 announced · 8 in use (auto)')
    expect($('time[data-ago]').textContent).toBe('2h ago')
  })
  it('follows the store: a disabled source, a new order, a custom monitor selection', () => {
    expect(installSources()).toBe(true)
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
})
