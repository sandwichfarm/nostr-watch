import { describe, expect, it } from 'vitest'
import { keepPrefLinks } from './pref-links'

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
})
