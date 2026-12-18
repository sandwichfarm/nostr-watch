import { describe, expect, it } from 'vitest'
import { carryRootAttrs, keepRootAttrs } from './carry'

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
