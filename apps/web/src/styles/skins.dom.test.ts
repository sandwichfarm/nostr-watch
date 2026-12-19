import { beforeEach, describe, expect, it } from 'vitest'
import { applyFont, applySkin, DEFAULT_SKIN, ensureSkinCss, isFont, isSkin, skinHref, SKINS } from './skins'

beforeEach(() => {
  document.head.innerHTML = ''
  delete document.documentElement.dataset.skin
  delete document.documentElement.dataset.font
})

describe('skins', () => {
  it('lists ten skins with refined-graphite as the inlined default', () => {
    expect(SKINS).toHaveLength(10)
    expect(DEFAULT_SKIN).toBe('refined-graphite')
    expect(skinHref('refined-graphite')).toBeNull()
    expect(skinHref('tui')).toBe('/skins/tui.css')
  })
  it('validates names', () => {
    expect(isSkin('paper')).toBe(true)
    expect(isSkin('evil.css')).toBe(false)
    expect(isSkin(42)).toBe(false)
  })
  it('loads a non-default skin once and sets the attribute', () => {
    expect(applySkin('hud')).toBe('hud')
    applySkin('hud')
    expect(document.querySelectorAll('link[data-skin-css="hud"]')).toHaveLength(1)
    expect(document.documentElement.dataset.skin).toBe('hud')
    expect(ensureSkinCss('refined-graphite')).toBeNull()
  })
  it('falls back to the default for unknown input', () => {
    expect(applySkin('../../x')).toBe(DEFAULT_SKIN)
    expect(document.querySelector('link[data-skin-css]')).toBeNull()
  })
})

describe('fonts', () => {
  it('geist is built in; alternates load lazily once', () => {
    expect(applyFont('geist')).toBe('geist')
    expect(document.documentElement.dataset.font).toBeUndefined()
    applyFont('plex')
    applyFont('plex')
    expect(document.querySelectorAll('link[data-font-css="plex"]')).toHaveLength(1)
    expect(document.documentElement.dataset.font).toBe('plex')
    expect(applyFont('comic')).toBe('geist')
    expect(isFont('inter')).toBe(true)
  })
})
