import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { focusSearch, goTo, G_WAIT_MS, installShortcuts, isTyping, type ShortcutDeps } from './shortcuts.ts'

const key = (k: string, init: KeyboardEventInit = {}, target: EventTarget = document.body) => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(e)
  return e
}

describe('single-key shortcuts (mockups shell.js › shortcuts)', () => {
  let deps: { [K in keyof ShortcutDeps]: ReturnType<typeof vi.fn> }
  let on = true
  let t = 0
  let off: () => void
  beforeEach(() => {
    document.body.innerHTML = ''
    on = true
    t = 1000
    deps = {
      enabled: vi.fn(() => on),
      search: vi.fn(),
      openPrefs: vi.fn(),
      toggleTheme: vi.fn(),
      go: vi.fn(),
    }
    off = installShortcuts(document, deps as unknown as ShortcutDeps, () => t)
  })
  afterEach(() => off())

  it('/ searches, , opens preferences, t flips the theme', () => {
    expect(key('/').defaultPrevented).toBe(true)
    expect(deps.search).toHaveBeenCalledTimes(1)
    expect(key(',').defaultPrevented).toBe(true)
    expect(deps.openPrefs).toHaveBeenCalledTimes(1)
    key('t')
    expect(deps.toggleTheme).toHaveBeenCalledTimes(1)
  })

  it('g then r/m/o/s goes to the section', () => {
    for (const [k, path] of [
      ['r', '/relays/'],
      ['m', '/monitors/'],
      ['o', '/operators/'],
      ['s', '/software/'],
    ]) {
      key('g')
      t += 200
      expect(key(k!).defaultPrevented).toBe(true)
      expect(deps.go).toHaveBeenLastCalledWith(path)
    }
    expect(deps.go).toHaveBeenCalledTimes(4)
  })

  it('the g waits only so long, and an unknown second key just ends it', () => {
    key('g')
    t += G_WAIT_MS + 1
    key('r')
    expect(deps.go).not.toHaveBeenCalled()
    key('g')
    key('x')
    key('r')
    expect(deps.go).not.toHaveBeenCalled()
    // the second key after g is not also its own shortcut
    key('g')
    key('t')
    expect(deps.toggleTheme).not.toHaveBeenCalled()
  })

  it('ignores keys typed into fields and keys with modifiers', () => {
    for (const html of [
      '<input>',
      '<textarea></textarea>',
      '<select></select>',
      '<div contenteditable="true"></div>',
    ]) {
      document.body.innerHTML = html
      const el = document.body.firstElementChild!
      key('/', {}, el)
      key('t', {}, el)
      key(',', {}, el)
    }
    expect(isTyping(document.body)).toBe(false)
    for (const m of ['metaKey', 'ctrlKey', 'altKey']) key('t', { [m]: true })
    expect(deps.search).not.toHaveBeenCalled()
    expect(deps.toggleTheme).not.toHaveBeenCalled()
    expect(deps.openPrefs).not.toHaveBeenCalled()
  })

  it('does nothing with the pref off', () => {
    on = false
    key('/')
    key(',')
    key('t')
    key('g')
    key('r')
    expect(deps.search).not.toHaveBeenCalled()
    expect(deps.openPrefs).not.toHaveBeenCalled()
    expect(deps.toggleTheme).not.toHaveBeenCalled()
    expect(deps.go).not.toHaveBeenCalled()
  })

  it('leaves ⌘K / Ctrl+K to the status bar, pref on or off', () => {
    const seen: boolean[] = []
    const cmdK = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') seen.push(true)
    }
    document.addEventListener('keydown', cmdK)
    on = false
    expect(key('k', { metaKey: true }).defaultPrevented).toBe(false)
    on = true
    key('k', { ctrlKey: true })
    document.removeEventListener('keydown', cmdK)
    expect(seen).toEqual([true, true])
    expect(Object.values(deps).filter((f) => f !== deps.enabled && f.mock.calls.length)).toEqual([])
  })

  it('stops after dispose', () => {
    off()
    key('t')
    expect(deps.toggleTheme).not.toHaveBeenCalled()
  })
})

describe('shortcut targets', () => {
  it('goes through the header link (soft navigation) when there is one', () => {
    document.body.innerHTML =
      '<header class="shell-header"><nav class="nav"><a href="/relays/">relays</a></nav></header>'
    const a = document.querySelector('a')!
    const click = vi.fn((e: Event) => e.preventDefault())
    a.addEventListener('click', click)
    goTo(document, '/relays/')
    expect(click).toHaveBeenCalledTimes(1)
  })
  it('focuses the header search (search-open.ts)', () => {
    document.body.innerHTML = '<header class="shell-header"><form class="search"><input></form></header>'
    const input = document.querySelector('input')!
    input.getClientRects = () => [{}] as unknown as DOMRectList
    focusSearch(document)
    expect(document.activeElement).toBe(input)
  })
})
