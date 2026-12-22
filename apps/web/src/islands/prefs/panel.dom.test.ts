import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { wirePage } from './mount.ts'
import PrefsPanel from './PrefsPanel.svelte'
import { filterRows, PANEL, rowText } from './logic.ts'
import { prefs, STORAGE_KEY, _resetShared } from '../../prefs/store.ts'
import { SLOT_KEY } from '../../napplets/policy.ts'

const stored = () => JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, unknown>
const row = (c: HTMLElement, key: string) => c.querySelector<HTMLElement>(`.pref[data-pref="${key}"]`)!
const visible = (el: Element | null) => !!el && !el.classList.contains('off')

beforeEach(() => {
  localStorage.clear()
  _resetShared()
  document.head.replaceChildren()
  document.documentElement.dataset.scheme = 'dark'
})
afterEach(() => _resetShared())

describe('filterRows', () => {
  it('applies a search entered before the panel loads and lets the visitor clear it', async () => {
    const { container } = render(PrefsPanel)
    container.dataset.prefsIsland = ''
    const search = document.createElement('input')
    search.dataset.prefsSearch = ''
    search.value = 'supplemental'
    container.prepend(search)
    const cleanup = wirePage()
    expect(row(container, 'local.mode').hidden).toBe(false)
    expect(row(container, 'appearance.scheme').hidden).toBe(true)
    await fireEvent.input(search, { target: { value: '' } })
    expect(row(container, 'appearance.scheme').hidden).toBe(false)
    cleanup()
  })
  it('hides the rows whose label and description miss the query', () => {
    const root = document.createElement('div')
    for (const r of PANEL[0]!.rows) {
      const d = document.createElement('div')
      d.className = 'pref'
      d.dataset.text = rowText(r)
      root.append(d)
    }
    expect(filterRows(root, 'THEME')).toBe(1)
    expect(filterRows(root, 'corners')).toBe(1) // the skin row's description
    expect(filterRows(root, 'zzz')).toBe(0)
    expect(filterRows(root, '  ')).toBe(PANEL[0]!.rows.length)
    expect([...root.children].every((c) => !(c as HTMLElement).hidden)).toBe(true)
  })
})

describe('PrefsPanel', () => {
  it('renders the mockup rows: groups, labels, a control each, hidden reset and changed dot', () => {
    const { container } = render(PrefsPanel)
    expect([...container.querySelectorAll('.pref-group')].map((g) => g.id)).toEqual(
      PANEL.map((g) => `group-${g.id}`),
    )
    const theme = row(container, 'appearance.scheme')
    expect(theme.querySelector('.lbl')!.textContent).toBe('theme')
    expect([...theme.querySelectorAll('.seg-ctl button')].map((b) => b.getAttribute('aria-pressed'))).toEqual(
      ['true', 'false', 'false'],
    )
    expect(visible(theme.querySelector('.reset'))).toBe(false)
    expect(visible(theme.querySelector('.changed'))).toBe(false)
    // one swatch per skin, the default marked, each rendering its own skin in place
    const skins = row(container, 'appearance.skin').querySelectorAll('.skin-pick button')
    expect(skins.length).toBe(10)
    expect(skins[0]!.textContent).toBe('refined-graphite · default')
    expect(skins[3]!.querySelector('.skin-swatch')!.getAttribute('data-skin')).toBe('phosphor')
    expect(document.head.querySelectorAll('link[data-skin-css]').length).toBe(9)
    expect(row(container, 'appearance.skin').querySelector('.ctl')!.classList.contains('wide')).toBe(true)
  })

  it('has every mockup row, in its order and wording, and each one changes the page', async () => {
    const { container } = render(PrefsPanel)
    const labels = (g: string) =>
      [...container.querySelectorAll(`#group-${g} .pref .lbl`)].map((l) => l.textContent!.trim())
    expect(labels('appearance')).toEqual([
      'theme',
      'density',
      'scale',
      'skin',
      'type',
      'headings',
      'relay colours',
      'scanlines',
      'numbers',
      'time',
      'relay audit layout',
    ])
    expect(labels('a11y')).toEqual(['single-key shortcuts', 'live announcements'])
    const opts = (k: string) =>
      [...row(container, k).querySelectorAll('.seg-ctl button')].map((b) => b.textContent)
    expect(opts('appearance.font')).toEqual([
      'geist',
      'inter',
      'plex',
      'jetbrains',
      'commit',
      'martian',
      'fragment',
    ])
    expect(opts('appearance.display')).toEqual(['sans', 'departure', 'geist pixel', 'silkscreen'])
    expect(opts('appearance.numbers')).toEqual(['1,234', '1 234', '1.234'])
    expect(opts('appearance.time')).toEqual(['relative', 'absolute', 'utc'])
    expect(opts('motion.transitions')).toEqual(['blocks', 'cascade', 'radiate', 'scan', 'deal', 'none'])
    expect(opts('a11y.announce')).toEqual(['off', 'summary', 'every change'])
    for (const k of ['appearance.font', 'motion.transitions'])
      expect(row(container, k).querySelector('.ctl')!.classList.contains('wide')).toBe(true)
    const root = document.documentElement
    // relay colours and scanlines: switches that flip <html> live
    const rc = row(container, 'appearance.relayColors').querySelector<HTMLElement>('[role="switch"]')!
    expect(rc.getAttribute('aria-checked')).toBe('true')
    await fireEvent.click(rc)
    flushSync()
    expect(rc.getAttribute('aria-checked')).toBe('false')
    expect(root.hasAttribute('data-relay-colors')).toBe(false)
    expect(stored()['appearance.relayColors']).toBe(false)
    await fireEvent.click(
      row(container, 'appearance.scanlines').querySelector<HTMLElement>('[role="switch"]')!,
    )
    expect(root.hasAttribute('data-scan')).toBe(false)
    // headings: the face's file loads only when chosen
    await fireEvent.click(row(container, 'appearance.display').querySelectorAll('.seg-ctl button')[1]!)
    expect(root.dataset.display).toBe('departure')
    expect(document.head.querySelector('link[data-display-css="departure"]')).not.toBeNull()
    await fireEvent.click(row(container, 'appearance.numbers').querySelectorAll('.seg-ctl button')[2]!)
    expect(root.dataset.numbers).toBe('dot')
    await fireEvent.click(row(container, 'appearance.time').querySelectorAll('.seg-ctl button')[2]!)
    expect(root.dataset.time).toBe('utc')
    await fireEvent.click(row(container, 'appearance.font').querySelectorAll('.seg-ctl button')[5]!)
    expect(root.dataset.font).toBe('martian')
    const sc = row(container, 'a11y.shortcuts').querySelector<HTMLElement>('[role="switch"]')!
    await fireEvent.click(sc)
    expect(stored()['a11y.shortcuts']).toBe(false)
    await fireEvent.click(row(container, 'a11y.announce').querySelectorAll('.seg-ctl button')[2]!)
    expect(stored()['a11y.announce']).toBe('all')
  })

  it('a segmented control sets its pref, shows the dot and reset, and reset restores the default', async () => {
    const { container } = render(PrefsPanel)
    const density = row(container, 'appearance.density')
    await fireEvent.click(density.querySelectorAll('.seg-ctl button')[1]!)
    expect(prefs().get('appearance.density')).toBe('compact')
    expect(stored()['appearance.density']).toBe('compact')
    expect(document.documentElement.dataset.density).toBe('compact')
    expect(density.querySelectorAll('.seg-ctl button')[1]!.getAttribute('aria-pressed')).toBe('true')
    expect(visible(density.querySelector('.changed'))).toBe(true)
    await fireEvent.click(density.querySelector('.reset')!)
    expect(prefs().get('appearance.density')).toBe('auto')
    expect(stored()['appearance.density']).toBeUndefined()
    expect(visible(density.querySelector('.reset'))).toBe(false)
  })

  it('switches toggle with aria-checked', async () => {
    const { container } = render(PrefsPanel)
    const sw = row(container, 'table.live').querySelector<HTMLElement>('[role="switch"]')!
    expect(sw.getAttribute('aria-checked')).toBe('true')
    expect(sw.getAttribute('aria-labelledby')).toBe(row(container, 'table.live').querySelector('.lbl')!.id)
    await fireEvent.click(sw)
    expect(prefs().get('table.live')).toBe(false)
    expect(sw.getAttribute('aria-checked')).toBe('false')
  })

  it('source rows reorder and switch sources, never switching off the last one', async () => {
    const { container } = render(PrefsPanel)
    const src = row(container, 'sources.order')
    const names = () => [...src.querySelectorAll('.srcrow')].map((r) => r.getAttribute('data-src'))
    expect(names()).toEqual(['rest', 'cvm', 'nip66'])
    expect(src.querySelector<HTMLButtonElement>('.srcrow .iconbtn')!.disabled).toBe(true)
    await fireEvent.click(src.querySelectorAll('.srcrow .iconbtn')[2]!) // move nip-66 up
    expect(names()).toEqual(['rest', 'nip66', 'cvm'])
    expect(src.querySelectorAll('.srcrow .grip')[1]!.textContent).toBe('2')
    const sw = (name: string) =>
      src.querySelector<HTMLElement>(`[role="switch"][aria-label="enable ${name}"]`)!
    await fireEvent.click(sw('api'))
    await fireEvent.click(sw('cvm'))
    expect(prefs().get('sources.enabled')).toEqual(['nip66'])
    await fireEvent.click(sw('nip-66'))
    expect(prefs().get('sources.enabled')).toEqual(['nip66'])
    expect(sw('nip-66').getAttribute('aria-checked')).toBe('true')
    expect(visible(src.querySelector('.reset'))).toBe(true)
    await fireEvent.click(src.querySelector('.reset')!)
    expect(prefs().get('sources.order')).toEqual(['rest', 'cvm', 'nip66'])
    expect(prefs().get('sources.enabled')).toEqual(['rest', 'cvm', 'nip66'])
  })

  it('monitors: auto clears a custom selection; custom with none chosen goes to the monitors page', async () => {
    prefs().set('monitors.selected', ['a'.repeat(64)])
    const { container } = render(PrefsPanel)
    const mon = row(container, 'monitors.selected')
    const [auto, custom] = mon.querySelectorAll('.seg-ctl button')
    expect(custom!.getAttribute('aria-pressed')).toBe('true')
    await fireEvent.click(auto!)
    expect(prefs().get('monitors.selected')).toEqual([])
    expect(auto!.getAttribute('aria-pressed')).toBe('true')
    const assign = vi.fn()
    vi.stubGlobal('location', { ...location, assign })
    await fireEvent.click(custom!)
    expect(assign).toHaveBeenCalledWith('/monitors/')
    vi.unstubAllGlobals()
  })

  it("a link's visit-only override is shown as a note, not as the choice or a change", () => {
    _resetShared()
    vi.stubGlobal('location', { ...location, search: '?scheme=light' })
    const { container } = render(PrefsPanel)
    vi.unstubAllGlobals()
    const theme = row(container, 'appearance.scheme')
    const seg = theme.querySelector('.seg-ctl')!
    expect([...seg.querySelectorAll('button')].map((b) => b.getAttribute('aria-pressed'))).toEqual([
      'true',
      'false',
      'false',
    ])
    expect(seg.getAttribute('title')).toBe('this visit: light (set by the link)')
    expect(visible(theme.querySelector('.changed'))).toBe(false)
    expect(row(container, 'appearance.density').querySelector('.seg-ctl')!.hasAttribute('title')).toBe(false)
  })

  it('compact (the drawer): its own search, the chosen group first, no duplicate ids', async () => {
    const { container } = render(PrefsPanel, { props: { compact: true, first: 'data' } })
    expect(container.querySelector('.pref-group')!.getAttribute('data-group')).toBe('data')
    expect(container.querySelectorAll('.pref-group[id]').length).toBe(0)
    const q = container.querySelector<HTMLInputElement>('input.prefsearch')!
    q.value = 'failover'
    await fireEvent.input(q)
    flushSync()
    const shown = [...container.querySelectorAll<HTMLElement>('.pref')].filter((r) => !r.hidden)
    expect(shown.map((r) => r.dataset.pref)).toEqual(['sources.failover'])
  })
})

describe('PrefsPanel › nip-66 freshness', () => {
  it('steps the multiplier, persists it, notes when nip-66 is not serving, and round-trips export/import', () => {
    prefs().set('sources.order', ['nip66', 'rest', 'cvm'])
    const { container } = render(PrefsPanel)
    const r = row(container, 'nip66.freshness')
    const out = () => r.querySelector('[data-freshness-value]')!.textContent
    const [less, more] = [...r.querySelectorAll<HTMLButtonElement>('.seg-ctl button')]
    expect(out()).toBe('1.10×')
    expect(r.querySelector('[data-freshness-note]')).toBeNull()
    fireEvent.click(more!)
    flushSync()
    expect(out()).toBe('1.15×')
    expect(stored()['nip66.freshness']).toBe(1.15)
    expect(visible(r.querySelector('.reset'))).toBe(true)
    for (let i = 0; i < 30; i++) fireEvent.click(less!)
    flushSync()
    expect(out()).toBe('1.00×')
    expect(less!.disabled).toBe(true)

    prefs().set('sources.enabled', ['rest', 'cvm'])
    flushSync()
    expect(r.querySelector('[data-freshness-note]')!.textContent).toMatch(/inactive/)

    const json = prefs().exportJson()
    prefs().reset()
    expect(prefs().get('nip66.freshness')).toBe(1.1)
    expect(prefs().importJson(json).applied).toContain('nip66.freshness')
    expect(prefs().get('nip66.freshness')).toBe(1)
  })

  it('animation speed: five presets and a validated custom value in ms with its multiplier (qol #15)', async () => {
    const { container } = render(PrefsPanel)
    const r = row(container, 'motion.speed')
    expect(r.querySelector('.lbl')!.textContent).toBe('animation speed')
    const btns = [...r.querySelectorAll<HTMLButtonElement>('.seg-ctl button')]
    expect(btns.map((b) => b.textContent)).toEqual([
      'fastest',
      'faster',
      'normal',
      'slower',
      'slowest',
      'custom',
    ])
    expect(btns.map((b) => b.getAttribute('aria-pressed'))).toEqual([
      'true',
      'false',
      'false',
      'false',
      'false',
      'false',
    ])
    expect(btns[0]!.title).toBe('0.5× the normal duration')
    expect(r.querySelector('input')).toBeNull()
    await fireEvent.click(btns[4]!)
    expect(stored()['motion.speed']).toBe('slowest')
    expect(visible(r.querySelector('.reset'))).toBe(true)

    await fireEvent.click(btns[5]!)
    const input = r.querySelector<HTMLInputElement>('input[type="number"]')!
    const factor = () => r.querySelector('[data-speed-factor]')!.textContent
    expect(input.value).toBe('500')
    expect(factor()).toBe('= 1×')
    await fireEvent.input(input, { target: { value: '800' } })
    expect(stored()['motion.speedMs']).toBe(800)
    expect(factor()).toBe('= 1.6×')
    // out of bounds or not whole: shown as invalid, never saved
    for (const bad of ['0', '1501', '12.5', '']) {
      await fireEvent.input(input, { target: { value: bad } })
      expect(input.getAttribute('aria-invalid')).toBe('true')
      expect(stored()['motion.speedMs']).toBe(800)
    }
    expect(r.querySelector('.sub.warn')!.textContent).toMatch(/1 to 1500 ms; still using 800 ms/)
    await fireEvent.input(input, { target: { value: '1' } })
    expect(factor()).toBe('= 0.002×')
    expect(input.getAttribute('aria-invalid')).toBe('false')

    const json = prefs().exportJson()
    await fireEvent.click(r.querySelector<HTMLButtonElement>('.reset')!)
    expect(prefs().get('motion.speed')).toBe('fastest')
    expect(prefs().get('motion.speedMs')).toBe(500)
    expect(r.querySelector('input')).toBeNull()
    expect(prefs().importJson(json).applied).toEqual(
      expect.arrayContaining(['motion.speed', 'motion.speedMs']),
    )
    expect(prefs().get('motion.speed')).toBe('custom')
    expect(prefs().get('motion.speedMs')).toBe(1)
  })

  it('loading graphic: on by default, its style, contrast and delay, round-tripping export/import (qol #16)', async () => {
    const { container } = render(PrefsPanel)
    const on = row(container, 'motion.loader').querySelector<HTMLButtonElement>('[role="switch"]')!
    expect(on.getAttribute('aria-checked')).toBe('true')
    const style = row(container, 'motion.loaderStyle')
    expect([...style.querySelectorAll('.seg-ctl button')].map((b) => b.textContent)).toEqual([
      'fluid',
      'hairlines',
      'minimal',
    ])
    await fireEvent.click(style.querySelectorAll<HTMLButtonElement>('.seg-ctl button')[1]!)
    await fireEvent.click(
      row(container, 'motion.loaderIntensity').querySelectorAll<HTMLButtonElement>('button')[0]!,
    )
    const delay = row(container, 'motion.loaderDelay')
    const out = () => delay.querySelector('[data-delay-value]')!.textContent
    const [less, more] = [...delay.querySelectorAll<HTMLButtonElement>('.seg-ctl button')]
    expect(out()).toBe('200 ms')
    await fireEvent.click(more!)
    expect(out()).toBe('250 ms')
    for (let i = 0; i < 30; i++) await fireEvent.click(more!)
    expect(out()).toBe('1000 ms')
    expect(more!.disabled).toBe(true)
    for (let i = 0; i < 30; i++) await fireEvent.click(less!)
    expect(out()).toBe('0 ms')
    expect(less!.disabled).toBe(true)
    await fireEvent.click(more!)
    // switched off, the delay is shown as not in effect
    await fireEvent.click(on)
    expect(on.getAttribute('aria-checked')).toBe('false')
    expect(delay.querySelector('.seg-ctl')!.classList.contains('inactive')).toBe(true)
    expect(stored()).toMatchObject({
      'motion.loader': false,
      'motion.loaderStyle': 'hairlines',
      'motion.loaderIntensity': 'low',
      'motion.loaderDelay': 50,
    })
    const json = prefs().exportJson()
    prefs().reset()
    expect(prefs().get('motion.loader')).toBe(true)
    expect(prefs().importJson(json).applied).toEqual(
      expect.arrayContaining([
        'motion.loader',
        'motion.loaderStyle',
        'motion.loaderIntensity',
        'motion.loaderDelay',
      ]),
    )
    expect(prefs().get('motion.loaderDelay')).toBe(50)
    expect(
      prefs().importJson(
        JSON.stringify({
          kind: 'nostr.watch/preferences',
          prefs: { 'motion.loaderDelay': 5000, 'motion.loaderStyle': 'lava' },
        }),
      ).rejected,
    ).toContain('motion.loaderStyle')
    expect(prefs().get('motion.loaderDelay')).toBe(1000)
  })
})
