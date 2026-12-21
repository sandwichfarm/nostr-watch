import { describe, expect, it } from 'vitest'
import { carryRootAttrs, keepPrefLinks, keepRootAttrs } from './carry'

describe('root attributes across a soft navigation', () => {
  it('keeps the visitor-owned prefs over the new document’s markup defaults, absent ones absent', () => {
    const root = document.createElement('html')
    root.setAttribute('data-skin', 'paper')
    root.setAttribute('data-display', 'silkscreen')
    root.setAttribute('data-scheme', 'light')
    root.setAttribute('data-storage', 'opfs') // not a pref: kept only when the swap drops it
    // relay colours off: no data-relay-colors before the swap
    const restore = keepRootAttrs(root)
    // the swap: the new document's markup (Base.astro) carries the defaults
    for (const a of [...root.attributes]) root.removeAttribute(a.name)
    root.setAttribute('data-skin', 'refined-graphite')
    root.setAttribute('data-display', 'sans')
    root.setAttribute('data-relay-colors', '')
    root.setAttribute('data-pref-group', 'data')
    restore()
    expect(root.getAttribute('data-skin')).toBe('paper')
    expect(root.getAttribute('data-display')).toBe('silkscreen')
    expect(root.hasAttribute('data-relay-colors')).toBe(false)
    expect(root.getAttribute('data-scheme')).toBe('light')
    expect(root.getAttribute('data-storage')).toBe('opfs')
    expect(root.getAttribute('data-pref-group')).toBe('data') // page-owned: the new page's value
  })
  it('wraps an event’s swap', () => {
    const root = document.createElement('html')
    root.setAttribute('data-scan', '')
    let swapped = false
    const ev = Object.assign(new Event('astro:before-swap'), {
      swap: () => {
        swapped = true
        root.removeAttribute('data-scan')
      },
    })
    carryRootAttrs(ev, root)
    ev.swap()
    expect(swapped).toBe(true)
    expect(root.hasAttribute('data-scan')).toBe(true)
    carryRootAttrs(new Event('x'), root) // no swap: nothing to wrap
  })
})

describe('pref stylesheets across a soft navigation', () => {
  const sheet = (doc: Document, href: string, attr?: string) => {
    const l = doc.createElement('link')
    l.rel = 'stylesheet'
    l.setAttribute('href', href)
    if (attr) l.setAttribute(attr, '')
    doc.head.append(l)
    return l
  }
  it('twins the loaded skin, font and heading sheets into the incoming head, once each', () => {
    const live = document.implementation.createHTMLDocument('live')
    sheet(live, '/skins/paper.css', 'data-skin-css')
    sheet(live, '/fonts/css/plex.css', 'data-font-css')
    sheet(live, '/fonts/css/silkscreen.css', 'data-display-css')
    sheet(live, '/_astro/page.css') // the leaving page's own sheet: not a pref
    const next = document.implementation.createHTMLDocument('next')
    sheet(next, '/fonts/css/plex.css') // already there: no second twin
    keepPrefLinks(live.head, next)
    const hrefs = Array.from(next.head.querySelectorAll('link'), (l) => l.getAttribute('href'))
    expect(hrefs.sort()).toEqual(['/fonts/css/plex.css', '/fonts/css/silkscreen.css', '/skins/paper.css'])
    keepPrefLinks(live.head, undefined) // no incoming document: nothing to do
  })
  it('carryRootAttrs twins them before the swap', () => {
    const root = document.documentElement
    const link = sheet(document, '/skins/hud.css', 'data-skin-css')
    const next = document.implementation.createHTMLDocument('next')
    const ev = Object.assign(new Event('astro:before-swap'), { swap: () => {}, newDocument: next })
    carryRootAttrs(ev, root)
    expect(next.head.querySelector('link[href="/skins/hud.css"]')).not.toBeNull()
    link.remove()
  })
})
