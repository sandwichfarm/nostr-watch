import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { coerce, defaults, defOf, REGISTRY } from './registry'
import { createPrefsStore, EXPORT_KIND, prefs, STORAGE_KEY, _resetShared } from './store'
import { BOOT_CONFIG, bootPrefs, HEAD_SCRIPT } from './head-script'
import { applyPrefsToRoot, resolveMotion, resolveScheme } from './apply'

const mem = () => {
  const m = new Map<string, string>()
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    m,
  }
}
const mm = (reduce: boolean, light: boolean) => (q: string) => ({
  matches: q.includes('reduce') ? reduce : q.includes('light') ? light : false,
})

beforeEach(() => {
  document.documentElement.removeAttribute('class')
  for (const a of [...document.documentElement.attributes]) document.documentElement.removeAttribute(a.name)
  document.head.innerHTML = ''
})

describe('registry', () => {
  it('has unique keys and valid defaults', () => {
    const keys = REGISTRY.map((d) => d.key)
    expect(new Set(keys).size).toBe(keys.length)
    for (const d of REGISTRY) expect(coerce(d, d.default)).toEqual(d.default)
    expect(defaults()['appearance.skin']).toBe('refined-graphite')
    expect(defaults()['appearance.font']).toBe('geist')
  })
  it('coerces untrusted values', () => {
    const skin = defOf('appearance.skin')!
    expect(coerce(skin, 'paper')).toBe('paper')
    expect(coerce(skin, '<script>')).toBeUndefined()
    const b = defOf('sources.failover')!
    expect(coerce(b, '1')).toBe(true)
    expect(coerce(b, 'false')).toBe(false)
    expect(coerce(b, 'x')).toBeUndefined()
    const n = defOf('monitors.minActive')!
    expect(coerce(n, '99')).toBe(20)
    expect(coerce(n, 0)).toBe(1)
    expect(coerce(n, 'nan')).toBeUndefined()
    const order = defOf('sources.order')!
    expect(coerce(order, 'cvm,bogus,cvm')).toEqual(['cvm', 'rest', 'nip66'])
    expect(coerce(order, 5)).toBeUndefined()
    const sel = defOf('monitors.selected')!
    expect(coerce(sel, ['a', '', 'a', 7, 'x'.repeat(200), 'b'])).toEqual(['a', 'b'])
    expect(defOf('nope')).toBeUndefined()
  })
})

describe('store', () => {
  it('persists only non-defaults and notifies', () => {
    const s = mem()
    const st = createPrefsStore({ storage: s })
    const fn = vi.fn()
    const off = st.subscribe(fn)
    expect(st.set('appearance.skin', 'paper')).toBe(true)
    expect(JSON.parse(s.m.get(STORAGE_KEY)!)).toEqual({ 'appearance.skin': 'paper' })
    expect(fn).toHaveBeenCalledWith(expect.objectContaining({ 'appearance.skin': 'paper' }), [
      'appearance.skin',
    ])
    expect(st.set('appearance.skin', 'paper')).toBe(true)
    expect(fn).toHaveBeenCalledTimes(1) // no change, no event
    expect(st.set('appearance.skin', 'bogus')).toBe(false)
    st.reset('appearance.skin')
    expect(s.m.has(STORAGE_KEY)).toBe(false)
    off()
    st.set('appearance.density', 'comfortable')
    expect(fn).toHaveBeenCalledTimes(2)
    st.reset()
    expect(st.get('appearance.density')).toBe('auto')
  })
  it('loads stored prefs and ignores junk', () => {
    const s = mem()
    s.setItem(STORAGE_KEY, JSON.stringify({ 'appearance.skin': 'tui', 'appearance.font': 'nope', evil: 1 }))
    const st = createPrefsStore({ storage: s })
    expect(st.get('appearance.skin')).toBe('tui')
    expect(st.get('appearance.font')).toBe('geist')
    s.setItem(STORAGE_KEY, '{broken')
    expect(createPrefsStore({ storage: s }).get('appearance.skin')).toBe('refined-graphite')
    s.setItem(STORAGE_KEY, '[1]')
    expect(createPrefsStore({ storage: s }).get('appearance.skin')).toBe('refined-graphite')
  })
  it('applies URL overrides: persisted for skin/font, session-only otherwise', () => {
    const s = mem()
    const st = createPrefsStore({ storage: s, search: '?skin=hud&motion=off&font=bad&vt=none' })
    expect(st.get('appearance.skin')).toBe('hud')
    expect(st.get('motion.mode')).toBe('off')
    expect(st.get('motion.transitions')).toBe('none')
    expect(st.overridden().sort()).toEqual(['motion.mode', 'motion.transitions'])
    // the visitor's own choices leave this visit's overrides out (a persisting override is a choice)
    expect(st.persisted()['motion.mode']).toBe('system')
    expect(st.persisted()['appearance.skin']).toBe('hud')
    expect(JSON.parse(s.m.get(STORAGE_KEY)!)).toEqual({ 'appearance.skin': 'hud' })
    st.set('motion.mode', 'reduced')
    expect(st.overridden()).toEqual(['motion.transitions'])
    expect(createPrefsStore({ storage: s }).get('motion.mode')).toBe('reduced')
  })
  it('survives a throwing storage', () => {
    const bad = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota')
      },
      removeItem: () => {
        throw new Error('x')
      },
    }
    const st = createPrefsStore({ storage: bad })
    expect(st.set('appearance.skin', 'soft')).toBe(true)
    expect(st.get('appearance.skin')).toBe('soft')
    expect(() => st.reset()).not.toThrow()
  })
  it('exports and imports', () => {
    const a = createPrefsStore({ storage: mem() })
    a.set('sources.order', ['rest', 'cvm', 'nip66'])
    const text = a.exportJson()
    expect(JSON.parse(text).kind).toBe(EXPORT_KIND)
    const b = createPrefsStore({ storage: mem() })
    const fn = vi.fn()
    b.subscribe(fn)
    const r = b.importJson(
      JSON.stringify({
        kind: EXPORT_KIND,
        prefs: { ...JSON.parse(text).prefs, 'appearance.skin': 'x', bogus: 1 },
      }),
    )
    expect(b.get('sources.order')).toEqual(['rest', 'cvm', 'nip66'])
    expect(r.rejected.sort()).toEqual(['appearance.skin', 'bogus'])
    expect(fn).toHaveBeenCalled()
    expect(b.importJson('nope').rejected).toEqual(['(not JSON)'])
    expect(b.importJson('{"prefs":{}}').rejected).toEqual(['(not a nostr.watch preferences file)'])
  })
  it('shares one page-wide store', () => {
    _resetShared()
    const a = prefs()
    expect(prefs()).toBe(a)
    _resetShared()
  })
})

describe('head script', () => {
  it('applies attributes before paint, preloading lazy CSS', () => {
    vi.useFakeTimers()
    const s = mem()
    s.setItem(
      STORAGE_KEY,
      JSON.stringify({ 'appearance.skin': 'paper', 'appearance.font': 'plex', 'motion.mode': 'full' }),
    )
    const out = bootPrefs(BOOT_CONFIG, document, s, '?scheme=light', mm(false, false))
    expect(out).toMatchObject({
      skin: 'paper',
      font: 'plex',
      scheme: 'light',
      motion: 'full',
      density: 'auto',
    })
    const root = document.documentElement
    expect(root.hasAttribute('data-density')).toBe(false) // auto: tokens.css decides by pointer type
    expect(root.dataset.skin).toBe('paper')
    expect(document.querySelector('link[data-skin-css="paper"]')?.getAttribute('href')).toBe(
      '/skins/paper.css',
    )
    expect(document.querySelector('link[data-font-css="plex"]')).not.toBeNull()
    expect(root.classList.contains('nw-pre-enter')).toBe(true)
    vi.advanceTimersByTime(900)
    expect(root.classList.contains('nw-pre-enter')).toBe(false)
    // a soft navigation inside the first 800 ms: the router's hold (nw-held) outlives the hard load's timer
    bootPrefs(BOOT_CONFIG, document, s, '', null)
    root.classList.add('nw-held')
    vi.advanceTimersByTime(900)
    expect(root.classList.contains('nw-pre-enter')).toBe(true)
    root.classList.remove('nw-pre-enter', 'nw-held')
    bootPrefs(BOOT_CONFIG, document, s, '', null) // idempotent links
    expect(document.querySelectorAll('link[data-skin-css]').length).toBe(1)
    vi.useRealTimers()
  })
  it('resolves system values and survives broken storage', () => {
    const out = bootPrefs(BOOT_CONFIG, document, { getItem: () => '{bad' }, '?skin=<x>', mm(true, true))
    expect(out).toMatchObject({ skin: 'refined-graphite', motion: 'reduced', scheme: 'light', font: 'geist' })
    expect(document.documentElement.hasAttribute('data-font')).toBe(false)
    expect(document.querySelector('link[data-skin-css]')).toBeNull()
    expect(bootPrefs(BOOT_CONFIG, document, null, '', null)).toMatchObject({ scheme: 'dark', motion: 'full' })
  })
  it('applies the heading face, relay colours, scanlines and the number and time styles before paint', () => {
    const s = mem()
    const root = document.documentElement
    // defaults: relay colours and scanlines on, sans headings with no extra font file, en numbers, relative time
    expect(bootPrefs(BOOT_CONFIG, document, s, '', null)).toMatchObject({
      display: 'sans',
      'relay-colors': '1',
      scan: '1',
      numbers: 'en',
      time: 'relative',
    })
    expect(root.hasAttribute('data-relay-colors')).toBe(true)
    expect(root.hasAttribute('data-scan')).toBe(true)
    expect(document.querySelector('link[data-display-css]')).toBeNull()
    s.setItem(
      STORAGE_KEY,
      JSON.stringify({
        'appearance.display': 'silkscreen',
        'appearance.relayColors': false,
        'appearance.scanlines': false,
        'appearance.numbers': 'space',
        'appearance.time': 'utc',
        'appearance.font': 'martian',
      }),
    )
    bootPrefs(BOOT_CONFIG, document, s, '', null)
    expect(root.dataset.display).toBe('silkscreen')
    expect(document.querySelector('link[data-display-css="silkscreen"]')?.getAttribute('href')).toBe(
      '/fonts/css/silkscreen.css',
    )
    expect(document.querySelector('link[data-font-css="martian"]')?.getAttribute('href')).toBe(
      '/fonts/css/martian.css',
    )
    expect(root.hasAttribute('data-relay-colors')).toBe(false)
    expect(root.hasAttribute('data-scan')).toBe(false)
    expect(root.dataset.numbers).toBe('space')
    expect(root.dataset.time).toBe('utc')
    // ?display= is a type-lab link: it overrides and is kept
    bootPrefs(BOOT_CONFIG, document, s, '?display=departure', null)
    expect(root.dataset.display).toBe('departure')
  })
  it('is a self-contained script string', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ 'appearance.skin': 'brutal' }))
    new Function(HEAD_SCRIPT)()
    expect(document.documentElement.dataset.skin).toBe('brutal')
    expect(HEAD_SCRIPT).not.toMatch(/<\/script/i)
    localStorage.clear()
  })
})

describe('apply', () => {
  afterEach(() => vi.restoreAllMocks())
  it('resolves scheme and motion', () => {
    expect(resolveScheme('light', null)).toBe('light')
    expect(resolveScheme('system', mm(false, true))).toBe('light')
    expect(resolveScheme('system', null)).toBe('dark')
    expect(resolveMotion('off', null)).toBe('off')
    expect(resolveMotion('system', mm(true, false))).toBe('reduced')
    expect(resolveMotion('system', null)).toBe('full')
  })
  it('re-applies on change', () => {
    const st = createPrefsStore({ storage: mem() })
    const off = applyPrefsToRoot(st, document, mm(false, false))
    expect(document.documentElement.dataset.motion).toBe('full')
    st.set('appearance.skin', 'tui')
    st.set('motion.mode', 'off')
    expect(document.documentElement.dataset.skin).toBe('tui')
    expect(document.documentElement.dataset.motion).toBe('off')
    const root = document.documentElement
    expect(root.hasAttribute('data-relay-colors')).toBe(true)
    st.set('appearance.relayColors', false)
    st.set('appearance.scanlines', false)
    st.set('appearance.display', 'geist-pixel')
    st.set('appearance.numbers', 'dot')
    st.set('appearance.time', 'absolute')
    expect(root.hasAttribute('data-relay-colors')).toBe(false)
    expect(root.hasAttribute('data-scan')).toBe(false)
    expect(root.dataset.display).toBe('geist-pixel')
    expect(document.querySelector('link[data-display-css="geist-pixel"]')).not.toBeNull()
    expect(root.dataset.numbers).toBe('dot')
    expect(root.dataset.time).toBe('absolute')
    st.set('appearance.display', 'sans')
    expect(root.dataset.display).toBe('sans')
    off()
    applyPrefsToRoot(st)()
  })
})
