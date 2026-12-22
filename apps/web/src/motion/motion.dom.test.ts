import { describe, expect, it, vi } from 'vitest'
import {
  audit,
  enterTimeline,
  exitSeconds,
  exitTimeline,
  groupsOf,
  inView,
  roleOf,
  units,
  cascade,
  CONCEPT_KEYS,
  isMirror,
  overlapOf,
  type Concept,
  type Geometry,
} from './choreo'
import {
  adoptLate,
  dirOf,
  ensureBand,
  freeze,
  installChoreoRouter,
  keepStyles,
  originOf,
  snapshot,
} from './router'
import { lateralEnter, lateralExit, lateralParts, lateralSign, SLIDE_PX } from './lateral'
import { changedKeys, createFlasher, FIELD_CLASS, FLASH_MS, ROW_CLASS } from './flash'
import { reveal } from './reveal'
import { loadGsap, gsapNow, _resetGsap, type Gsap } from './gsap'
import { ANIMATABLE, PRIM, ROLES, TIME } from './tokens'

// ---- a recording GSAP double ------------------------------------------------------------------
type FakeTl = {
  tweens: { targets: () => unknown[]; vars: Record<string, unknown>; at: unknown }[]
  cbs: Record<string, () => void>
  state: string[]
  [k: string]: any
}
function fakeG() {
  const made: FakeTl[] = []
  function tl(): FakeTl {
    const tweens: { targets: () => unknown[]; vars: Record<string, unknown>; at: unknown }[] = []
    const cbs: Record<string, () => void> = {}
    let ts = 1
    const self: FakeTl = {
      tweens,
      cbs,
      state: [] as string[],
      from(t: unknown, vars: Record<string, unknown>, at: unknown) {
        tweens.push({ targets: () => (Array.isArray(t) ? t : [t]), vars, at })
        return self
      },
      to(t: unknown, vars: Record<string, unknown>, at: unknown) {
        tweens.push({ targets: () => (Array.isArray(t) ? t : [t]), vars, at })
        return self
      },
      fromTo(t: unknown, _from: Record<string, unknown>, vars: Record<string, unknown>, at: unknown) {
        tweens.push({ targets: () => (Array.isArray(t) ? t : [t]), vars: { ..._from, to: vars }, at })
        return self
      },
      progress() {
        self.state.push('progress')
        return self
      },
      timeScale(v?: number) {
        if (v === undefined) return ts
        ts = v
        return self
      },
      duration: () => 1,
      reverse() {
        self.state.push('reverse')
        return self
      },
      play() {
        self.state.push('play')
        return self
      },
      pause() {
        self.state.push('pause')
        return self
      },
      kill() {
        self.state.push('kill')
        return self
      },
      time: () => 0,
      totalTime() {
        return self
      },
      added: [] as [unknown, number][],
      add(child: unknown, at: number) {
        self.added.push([child, at])
        return self
      },
      eventCallback(n: string, f: () => void) {
        cbs[n] = f
        return self
      },
      getChildren: () => tweens,
    }
    made.push(self)
    return self
  }
  const G = {
    timeline: vi.fn(() => tl()),
    to: vi.fn((_t: unknown, v: { onComplete?: () => void }) => v.onComplete?.()),
    fromTo: vi.fn(),
    delayedCall: vi.fn((_s: number, fn: () => void) => fn()),
    made,
  }
  return G as unknown as Gsap & {
    made: typeof made
    to: ReturnType<typeof vi.fn>
    fromTo: ReturnType<typeof vi.fn>
    delayedCall: ReturnType<typeof vi.fn>
  }
}
// jsdom has no layout: give every element a visible box, ordered by DOM index
const geo = (hidden: Element[] = []): Geometry => {
  let i = 0
  const pos = new WeakMap<Element, number>()
  return {
    rect: (el) => {
      if (!pos.has(el)) pos.set(el, i++)
      const y = pos.get(el)! * 10
      return { top: y, left: 0, width: 100, height: 8, bottom: y + 8, right: 100 } as DOMRect
    },
    viewport: () => ({ w: 1000, h: 1000 }),
    shown: (el) => !hidden.includes(el) && !el.matches('script, style'),
    paints: (el) => el.classList.contains('panel'),
  }
}
const page = () => {
  document.body.innerHTML = `
    <header data-persist><a href="/">nw</a></header>
    <main><h1>Relays</h1><div class="toolbar">t</div>
      <table><thead><tr><th>h</th></tr></thead><tbody><tr><td>a</td></tr><tr><td>b</td></tr></tbody></table>
      <section class="panel"><div data-reveal="number">1</div><p>x</p></section>
      <div data-reveal="card" data-reveal-order="9">late</div><script>1</script></main>`
  return document.querySelector('main')!
}

describe('tokens', () => {
  it('only animates compositor-friendly properties with eased curves', () => {
    for (const r of ROLES)
      for (const d of ['forward', 'back', 'lateral'] as const) {
        const v = PRIM[r](d)
        expect(v.ease).not.toMatch(/none|linear/)
        for (const k of Object.keys(v))
          if (!['duration', 'ease'].includes(k)) expect(ANIMATABLE.has(k)).toBe(true)
      }
    expect(PRIM.card('back').x).toBe(-10)
    expect(PRIM.card('forward').x).toBe(10)
  })
})

describe('choreo', () => {
  it('roles, exhaustive units and reading-order groups', () => {
    const main = page()
    const g = geo()
    const u = units(main, g)
    expect(u.some((e) => e.matches('script, header'))).toBe(false)
    expect(u.map((e) => e.tagName.toLowerCase())).toEqual(
      expect.arrayContaining(['h1', 'div', 'table', 'section']),
    )
    expect(roleOf(main.querySelector('h1')!)).toBe('title')
    expect(roleOf(main.querySelector('tr')!)).toBe('row')
    expect(roleOf(main.querySelector('thead')!)).toBe('head')
    expect(roleOf(main.querySelector('.toolbar')!)).toBe('toolbar')
    for (const [html, role] of [
      ['<hr>', 'rule'],
      ['<div data-cells></div>', 'board'],
      ['<svg></svg>', 'chart'],
      ['<div class="tile"></div>', 'number'],
      ['<div class="crumb"></div>', 'crumb'],
      ['<p></p>', 'card'],
      // the mockups' numeric phases, when no selector says otherwise
      ['<p data-reveal="0"></p>', 'title'],
      ['<span data-reveal="1"></span>', 'toolbar'],
      ['<div data-reveal="2"></div>', 'card'],
      ['<div data-reveal="3"></div>', 'chart'],
      ['<tr data-reveal="2"></tr>', 'row'],
      ['<h1 class="px-h1" data-reveal="0"></h1>', 'title'],
      ['<div class="tile" data-reveal="2"></div>', 'number'],
      ['<div class="app-row"></div>', 'toolbar'],
      ['<div class="napplet-host"></div>', 'chart'],
      ['<div class="section-head"></div>', 'head'],
    ] as const) {
      const d = document.createElement(html.startsWith('<tr') ? 'tbody' : 'div')
      d.innerHTML = html
      expect(roleOf(d.firstElementChild!)).toBe(role)
    }
    const groups = groupsOf(u, g)
    expect(groups.at(-1)!.els[0]!.textContent).toBe('late')
    expect(units(main, geo([main.querySelector('h1')!])).some((e) => e.tagName === 'H1')).toBe(false)
    expect(
      inView({ top: -5, bottom: -1, left: 0, right: 1, width: 1, height: 4 } as DOMRect, { w: 10, h: 10 }),
    ).toBe(false)
  })
  it('cascade overlaps groups and caps long groups', () => {
    const G = fakeG()
    const t = G.timeline() as unknown as ReturnType<Gsap['timeline']>
    const rows = Array.from({ length: 50 }, () => document.createElement('tr'))
    const end = cascade(
      t,
      [
        { role: 'title', els: [document.createElement('h1')] },
        { role: 'row', els: rows },
      ],
      'forward',
    )
    const ats = G.made[0]!.tweens.map((x: { at: unknown }) => x.at as number)
    expect(ats[0]).toBe(0)
    expect(ats[1]).toBeCloseTo(PRIM.title('forward').duration * TIME.overlap)
    expect(end).toBeGreaterThan(ats[1]!)
  })
  it('enter is paused; exit is the mirrored enter at 1.8x; audit finds orphans', () => {
    const main = page()
    const G = fakeG()
    const en = enterTimeline(G, main, { geo: geo() }) as unknown as ReturnType<typeof fakeG>['made'][0]
    expect(G.timeline).toHaveBeenCalledWith({ paused: true })
    expect(en.tweens.length).toBeGreaterThan(2)
    const ex = exitTimeline(G, main, { geo: geo(), keep: main.querySelector('h1') })
    expect(ex.timeScale()).toBe(TIME.exitScale)
    expect(exitSeconds(ex)).toBeCloseTo(1 / 1.8)
    expect(audit(main, en as never, geo()).count).toBe(0)
    const stray = document.createElement('p')
    stray.textContent = 'orphan'
    document.body.append(stray)
    expect(audit(document.body, en as never, geo()).orphans.join()).toContain('orphan')
    expect(enterTimeline(G, main, { concept: 'none', geo: geo() })).toBeDefined()
  })
})

describe('router (ClientRouter spike)', () => {
  const nav = (type: string, extra: Record<string, unknown> = {}) => Object.assign(new Event(type), extra)
  it('overlaps exit and enter across a swap', async () => {
    const main = page()
    const G = fakeG()
    let t = 0
    const timers: (() => void)[] = []
    const r = installChoreoRouter({
      mode: () => 'full',
      loadG: async () => G,
      geo: geo(),
      now: () => t,
      later: (fn) => timers.push(fn),
    })
    const loaded = vi.fn(async () => {})
    const prep = nav('astro:before-preparation', { direction: 'forward', loader: loaded })
    document.dispatchEvent(prep)
    await (prep as unknown as { loader: () => Promise<void> }).loader()
    expect(loaded).toHaveBeenCalled()
    // the exit plays on an inert copy that took the live page's place (its islands keep their own DOM)
    const ghost = document.querySelector<HTMLElement>('main.choreo-ghost')!
    expect(ghost).not.toBe(main)
    expect(main.isConnected).toBe(false)
    expect(ghost.textContent).toBe(main.textContent)
    expect(ghost.style.position).toBe('fixed')
    const exitTl = G.made.at(-1)!
    expect(exitTl.tweens.every((t) => t.targets().every((e) => ghost.contains(e as Node)))).toBe(true)
    expect(exitTl.state).toContain('reverse')
    // Astro swap replaces the body; the ghost must be re-attached
    const skip = vi.fn()
    const swap = nav('astro:before-swap', {
      swap: () => {
        document.body.innerHTML = '<main><h1>Relay</h1><p>new</p></main>'
      },
      viewTransition: { skipTransition: skip },
    })
    document.dispatchEvent(swap)
    ;(swap as unknown as { swap: () => void }).swap()
    expect(skip).toHaveBeenCalled()
    expect(document.body.contains(ghost)).toBe(true)
    // the new page stays hidden from the swap until its enter has applied the hidden state (no flash)
    expect(document.documentElement.classList.contains('nw-pre-enter')).toBe(true)
    t = 100
    document.dispatchEvent(nav('astro:page-load'))
    await vi.waitFor(() => expect(G.delayedCall).toHaveBeenCalled())
    expect(document.documentElement.classList.contains('nw-pre-enter')).toBe(false)
    const wait = G.delayedCall.mock.calls.at(-1)![0] as number
    expect(wait).toBeCloseTo((1 / 1.8) * TIME.enterAfterExit - 0.1)
    expect(G.made.at(-1)!.state).toContain('play')
    expect(document.activeElement?.textContent).toBe('Relay')
    exitTl.cbs.onReverseComplete!()
    expect(document.body.contains(ghost)).toBe(false)
    timers.forEach((f) => f())
    G.made.at(-1)!.cbs.onComplete!()
    expect(r.current()).toBeNull()
    r.uninstall()
  })
  it('a next page slower than the exit is still held hidden from the swap until its enter is built', async () => {
    page()
    const G = fakeG()
    const r = installChoreoRouter({ mode: () => 'full', loadG: async () => G, geo: geo(), later: () => {} })
    try {
      const prep = nav('astro:before-preparation', { direction: 'forward', loader: async () => {} })
      document.dispatchEvent(prep)
      await (prep as unknown as { loader: () => Promise<void> }).loader()
      G.made.at(-1)!.cbs.onReverseComplete!() // the exit ended: the ghost is gone before the page arrives
      expect(document.querySelector('.choreo-ghost')).toBeNull()
      const swap = nav('astro:before-swap', {
        swap: () => (document.body.innerHTML = '<main><h1>late</h1><p>page</p></main>'),
      })
      document.dispatchEvent(swap)
      ;(swap as unknown as { swap: () => void }).swap()
      expect(document.documentElement.classList.contains('nw-pre-enter')).toBe(true)
      document.dispatchEvent(nav('astro:page-load'))
      await vi.waitFor(() => expect(document.documentElement.classList.contains('nw-pre-enter')).toBe(false))
    } finally {
      r.uninstall()
      document.documentElement.classList.remove('nw-pre-enter')
    }
  })
  it('interrupts, fades in reduced mode, and stays out of the way when off', async () => {
    page()
    const G = fakeG()
    const r = installChoreoRouter({ mode: () => 'reduced', loadG: async () => G, geo: geo(), later: () => 0 })
    const prep = nav('astro:before-preparation', { direction: 'back', loader: async () => {} })
    document.dispatchEvent(prep)
    await (prep as unknown as { loader: () => Promise<void> }).loader()
    expect(G.to).toHaveBeenCalled()
    const swap = nav('astro:before-swap', {
      swap: () => document.body.insertAdjacentHTML('beforeend', '<main><h1>x</h1></main>'),
    })
    document.dispatchEvent(swap)
    ;(swap as unknown as { swap: () => void }).swap()
    document.dispatchEvent(nav('astro:page-load'))
    await vi.waitFor(() => expect(G.fromTo).toHaveBeenCalled())
    // a second navigation drops the previous ghost
    const prep2 = nav('astro:before-preparation', { loader: async () => {} })
    document.dispatchEvent(prep2)
    await (prep2 as unknown as { loader: () => Promise<void> }).loader()
    r.uninstall()
    const off = installChoreoRouter({ mode: () => 'off', loadG: async () => G })
    const p3 = nav('astro:before-preparation', { loader: async () => {} })
    const orig = (p3 as unknown as { loader: unknown }).loader
    document.dispatchEvent(p3)
    expect((p3 as unknown as { loader: unknown }).loader).toBe(orig)
    document.dispatchEvent(nav('astro:before-swap', { swap: () => {} }))
    document.dispatchEvent(nav('astro:page-load'))
    off.uninstall()
  })
  it('an island that mounts before the enter starts rebuilds it; one that mounts later chains in', async () => {
    page()
    const G = fakeG()
    const pending: (() => void)[] = []
    G.delayedCall.mockImplementation((_s: number, fn: () => void) => void pending.push(fn))
    const r = installChoreoRouter({ mode: () => 'full', loadG: async () => G, geo: geo(), later: () => 0 })
    const prep = nav('astro:before-preparation', { direction: 'forward', loader: async () => {} })
    document.dispatchEvent(prep)
    await (prep as unknown as { loader: () => Promise<void> }).loader()
    const swap = nav('astro:before-swap', {
      swap: () => (document.body.innerHTML = '<main><h1>n</h1><div class="host"><p>static</p></div></main>'),
    })
    document.dispatchEvent(swap)
    ;(swap as unknown as { swap: () => void }).swap()
    document.dispatchEvent(nav('astro:page-load'))
    await vi.waitFor(() => expect(pending.length).toBe(1))
    const first = r.current() as unknown as FakeTl
    const host = document.querySelector<HTMLElement>('main .host')!
    host.innerHTML = '<p>live</p><p>more</p>'
    expect(adoptLate(host)).toBe(true)
    expect(first.state).toEqual(['progress', 'kill']) // the old one leaves no hidden state behind
    const second = r.current() as unknown as FakeTl
    expect(second).not.toBe(first)
    const targets = second.tweens.flatMap((t) => t.targets()) as Element[]
    expect(targets.length).toBeGreaterThan(0)
    expect(targets.every((e) => e.isConnected)).toBe(true) // built on the live DOM, island included
    expect(targets.some((e) => e.contains(host.firstElementChild))).toBe(true)
    pending[0]!() // its scheduled start plays whichever enter is current
    expect(second.state).toContain('play')
    // now playing: a later island's blocks join as their own chain inside the running enter
    host.innerHTML = '<p>later</p>'
    expect(adoptLate(host)).toBe(true)
    expect(r.current()).toBe(second as never)
    expect(second.added).toHaveLength(1)
    const sub = second.added[0]![0] as FakeTl
    expect(sub.tweens.flatMap((t) => t.targets()).map((e) => (e as Element).textContent)).toEqual(['later'])
    r.uninstall()
  })
  it('keepStyles: the leaving page’s own stylesheets come back first in <head>', () => {
    document.head.innerHTML =
      '<style id="shared"></style><style id="page-a"></style><style id="page-b"></style>'
    const before = Array.from(document.head.querySelectorAll('style'))
    // Astro's head swap keeps what both pages share and drops the rest
    before.slice(1).forEach((e) => e.remove())
    document.head.insertAdjacentHTML('beforeend', '<style id="next"></style>')
    const kept = keepStyles(document, before)
    expect(kept.map((e) => e.id)).toEqual(['page-a', 'page-b'])
    expect(Array.from(document.head.children).map((e) => e.id)).toEqual([
      'page-a',
      'page-b',
      'shared',
      'next',
    ])
  })
  it('the leaving page’s own <link> is never taken out of <head> (a re-inserted link reloads: the ghost re-flows)', async () => {
    document.head.innerHTML =
      '<link rel="stylesheet" href="/app.css"><link rel="stylesheet" href="/page-a.css"><style id="a"></style>'
    const pageA = document.head.querySelector('link[href="/page-a.css"]')!
    page()
    const G = fakeG()
    const r = installChoreoRouter({ mode: () => 'full', loadG: async () => G, geo: geo(), later: () => {} })
    const prep = nav('astro:before-preparation', { direction: 'forward', loader: async () => {} })
    document.dispatchEvent(prep)
    await (prep as unknown as { loader: () => Promise<void> }).loader()
    const next = document.implementation.createHTMLDocument('')
    next.head.innerHTML = '<link rel="stylesheet" href="/app.css"><link rel="stylesheet" href="/page-b.css">'
    next.body.innerHTML = '<main><h1>b</h1></main>'
    const removed: Element[] = []
    new MutationObserver((ms) =>
      ms.forEach((m) => removed.push(...(Array.from(m.removedNodes) as Element[]))),
    ).observe(document.head, { childList: true })
    // what Astro's swapHeadElements does: keep what the new head also has (same href), drop the rest, append new
    const astroSwap = () => {
      for (const el of Array.from(document.head.children)) {
        const href = el.matches('link[rel=stylesheet]') ? el.getAttribute('href') : null
        const twin = href ? next.head.querySelector(`link[rel=stylesheet][href="${href}"]`) : null
        if (twin) twin.remove()
        else el.remove()
      }
      document.head.append(...Array.from(next.head.children))
      document.body.replaceWith(next.body)
    }
    const swap = nav('astro:before-swap', { swap: astroSwap, newDocument: next })
    try {
      document.dispatchEvent(swap)
      ;(swap as unknown as { swap: () => void }).swap()
      await Promise.resolve()
      expect(removed).not.toContain(pageA)
      expect(pageA.isConnected).toBe(true)
      // the new page's own sheet comes after it (wins a tie) and nothing is doubled
      const hrefs = Array.from(document.head.querySelectorAll('link'), (l) => l.getAttribute('href'))
      expect(hrefs).toEqual(['/app.css', '/page-a.css', '/page-b.css'])
      expect(document.head.querySelector('style#a')).not.toBeNull() // <style>s are put back as before
    } finally {
      r.uninstall()
    }
  })
  it('snapshot: an inert copy takes the live page’s place', () => {
    document.body.innerHTML = '<main id="main"><p>x</p><canvas width="5" height="5"></canvas></main>'
    const live = document.querySelector('main')!
    const copy = snapshot(live)
    expect(copy).not.toBe(live)
    expect(live.isConnected).toBe(false)
    expect(document.querySelector('main')).toBe(copy)
    expect(copy.querySelectorAll('canvas')).toHaveLength(1)
  })
  it('direction hints and freeze', () => {
    const a = document.createElement('a')
    const wrap = document.createElement('nav')
    wrap.dataset.navDir = 'lateral'
    wrap.append(a)
    expect(dirOf(Object.assign(new Event('x'), { sourceElement: a }))).toBe('lateral')
    expect(dirOf(Object.assign(new Event('x'), { direction: 'back' }))).toBe('back')
    expect(dirOf(new Event('x'))).toBe('forward')
    const m = document.createElement('main')
    m.id = 'main'
    m.innerHTML = '<iframe></iframe>'
    freeze(m, { top: 10, left: 0, width: 50, height: 5000 } as DOMRect, 800)
    expect(m.style.height).toBe('790px')
    expect(m.querySelector('iframe')).toBeNull()
    expect(m.id).toBe('')
  })
})

describe('flash (#13)', () => {
  it('flashes the row and only changed fields in the same frame, batched', () => {
    let frames: (() => void)[] = []
    const timers: (() => void)[] = []
    const f = createFlasher({
      mode: () => 'full',
      frame: (fn) => frames.push(fn),
      later: (fn) => timers.push(fn),
    })
    document.body.innerHTML = '<table><tr><td>a</td><td>b</td></tr></table>'
    const row = document.querySelector('tr')!
    const [a, b] = Array.from(row.cells)
    f.flash(row, [a!])
    f.flash(row, [a!])
    expect(frames.length).toBe(1)
    expect(f.isFlashing(row)).toBe(true)
    frames[0]!()
    expect(row.classList.contains(ROW_CLASS)).toBe(true)
    expect(a!.classList.contains(FIELD_CLASS)).toBe(true)
    expect(b!.classList.contains(FIELD_CLASS)).toBe(false)
    frames = []
    f.flash(row, [b!]) // re-flash before the first one ends
    frames[0]!()
    timers[0]!() // stale cleanup is ignored
    expect(row.classList.contains(ROW_CLASS)).toBe(true)
    timers[1]!()
    expect(row.classList.contains(ROW_CLASS)).toBe(false)
    expect(f.isFlashing(row)).toBe(false)
  })
  it('reduced = the same classes for the same second (static by CSS), off = nothing, detached rows skipped', () => {
    let mode: 'full' | 'reduced' | 'off' = 'reduced'
    const waits: number[] = []
    const f = createFlasher({ mode: () => mode, frame: (fn) => fn(), later: (_, ms) => waits.push(ms) })
    const row = document.createElement('tr')
    document.body.append(row)
    f.flash(row)
    expect(row.classList.contains(ROW_CLASS)).toBe(true)
    expect(waits).toEqual([FLASH_MS])
    const detached = document.createElement('tr')
    f.flash(detached)
    expect(detached.className).toBe('')
    mode = 'off'
    const r2 = document.createElement('tr')
    f.flash(r2)
    expect(f.isFlashing(r2)).toBe(false)
    const g = createFlasher({ mode: () => 'full', enabled: () => false, frame: (fn) => fn() })
    g.flash(row)
    expect(changedKeys(undefined, { a: 1 }, ['a'])).toEqual([])
    expect(changedKeys({ a: 1, b: [1] }, { a: 2, b: [1] }, ['a', 'b'])).toEqual(['a'])
  })
})

describe('reveal action and gsap loader', () => {
  it('sets and clears data attributes', () => {
    const el = document.createElement('div')
    const a = reveal(el, 'card')
    expect(el.dataset.reveal).toBe('card')
    a.update({ role: 'row', order: 3 })
    expect(el.dataset.revealOrder).toBe('3')
    a.update({ role: 'row' })
    expect(el.dataset.revealOrder).toBeUndefined()
    a.destroy()
    expect(el.dataset.reveal).toBeUndefined()
  })
  it('loads gsap once', async () => {
    _resetGsap()
    const G = {} as Gsap
    const imp = vi.fn(async () => ({ gsap: G }))
    expect(gsapNow()).toBeNull()
    await Promise.all([loadGsap(imp), loadGsap(imp)])
    expect(imp).toHaveBeenCalledTimes(1)
    expect(gsapNow()).toBe(G)
    _resetGsap()
  })
})

describe('lateral tab moves', () => {
  const nav = (type: string, extra: Record<string, unknown> = {}) => Object.assign(new Event(type), extra)
  const tabPage = (cur = 1) => {
    document.body.innerHTML = `<main><header data-reveal="title"><h1>r</h1></header><div class="vitals">v</div>
      <nav class="seg-ctl tabs">${['a', 'b', 'c']
        .map(
          (h, i) =>
            `<a href="/${h}/" data-nav-dir="lateral"${i === cur ? ' aria-current="page"' : ''}>${h}</a>`,
        )
        .join('')}</nav><section class="relay-body"><p>body</p></section><script>1</script></main>`
    return document.querySelector('main')!
  }
  it('signs the move by tab order', () => {
    tabPage(1)
    const links = document.querySelectorAll('nav.tabs a')
    expect(lateralSign(links[2])).toBe(1)
    expect(lateralSign(links[0])).toBe(-1)
    expect(lateralSign(links[1])).toBe(0)
    expect(lateralSign(document.querySelector('h1'))).toBe(0)
    expect(lateralSign(null)).toBe(0)
    links[1].removeAttribute('aria-current')
    expect(lateralSign(links[2])).toBe(0)
  })
  it('keeps the head and slides only the body', () => {
    const main = tabPage()
    const { keep, move } = lateralParts(main)
    expect(keep.map((e) => e.tagName)).toEqual(['HEADER', 'DIV', 'NAV'])
    expect(move.map((e) => e.className)).toEqual(['relay-body'])
    const plain = document.createElement('main')
    expect(lateralParts(plain)).toEqual({ keep: [], move: [plain] })
    const G = fakeG()
    const en = lateralEnter(G, main, -1) as unknown as FakeTl
    const slide = en.tweens.find((t) => t.targets()[0] === move[0])!
    expect(slide.vars.x).toBe(-SLIDE_PX)
    expect(en.tweens.some((t) => t.targets().includes(keep[2]))).toBe(true)
    const ex = lateralExit(G, main, -1) as unknown as FakeTl
    expect(ex.tweens[0].vars.x).toBe(SLIDE_PX)
    const empty = document.createElement('main')
    empty.innerHTML = '<nav class="tabs"><a>x</a></nav>'
    expect((lateralExit(G, empty, 1) as unknown as FakeTl).tweens).toEqual([])
    expect((lateralEnter(G, empty, 1) as unknown as FakeTl).tweens.length).toBe(1)
  })
  it('router slides on a tab click and keeps the head until the swap', async () => {
    const main = tabPage(0)
    const G = fakeG()
    const r = installChoreoRouter({ mode: () => 'full', loadG: async () => G, geo: geo(), later: () => 0 })
    const src = document.querySelectorAll('nav.tabs a')[2]
    const prep = nav('astro:before-preparation', { sourceElement: src, loader: async () => {} })
    document.dispatchEvent(prep)
    await (prep as unknown as { loader: () => Promise<void> }).loader()
    const exitTl = G.made.at(-1)!
    expect(exitTl.state).toContain('play')
    expect(exitTl.tweens[0].vars.x).toBe(-SLIDE_PX)
    const ghost = document.querySelector('main.choreo-ghost')!
    expect(main.isConnected).toBe(false)
    exitTl.cbs.onComplete!() // exit finished before the swap: the ghost stays until the swap
    expect(document.body.contains(ghost)).toBe(true)
    const swap = nav('astro:before-swap', { swap: () => (document.body.innerHTML = '') })
    document.dispatchEvent(swap)
    ;(swap as unknown as { swap: () => void }).swap()
    expect(document.body.contains(ghost)).toBe(false)
    tabPage(2)
    document.dispatchEvent(nav('astro:page-load'))
    await vi.waitFor(() => expect(G.delayedCall).toHaveBeenCalled())
    const en = G.made.at(-1)!
    expect(en.tweens.find((t) => (t.targets()[0] as Element).matches?.('.relay-body'))!.vars.x).toBe(SLIDE_PX)
    // a late island in the new page joins the running enter; one outside it doesn't
    en.state.length = 0
    const late = document.createElement('div')
    expect(adoptLate(late)).toBe(false)
    document.querySelector('main .relay-body')!.append(late)
    expect(adoptLate(late)).toBe(true)
    r.uninstall()
    expect(adoptLate(late)).toBe(false)
  })
  it('a slow exit still overlaps the new page, then drops', async () => {
    const main = tabPage(2)
    const G = fakeG()
    const r = installChoreoRouter({ mode: () => 'full', loadG: async () => G, geo: geo(), later: () => 0 })
    const prep = nav('astro:before-preparation', {
      sourceElement: document.querySelectorAll('nav.tabs a')[0],
      loader: async () => {},
    })
    document.dispatchEvent(prep)
    await (prep as unknown as { loader: () => Promise<void> }).loader()
    const exitTl = G.made.at(-1)!
    expect(exitTl.tweens[0].vars.x).toBe(SLIDE_PX)
    const ghost = document.querySelector('main.choreo-ghost')!
    expect(ghost).not.toBe(main)
    const swap = nav('astro:before-swap', { swap: () => (document.body.innerHTML = '') })
    document.dispatchEvent(swap)
    ;(swap as unknown as { swap: () => void }).swap()
    expect(document.body.contains(ghost)).toBe(true)
    exitTl.cbs.onComplete!()
    expect(document.body.contains(ghost)).toBe(false)
    r.uninstall()
  })
})

describe('root prefs survive a swap', () => {
  it('restores data-* attributes Astro drops from <html>', () => {
    const r = installChoreoRouter({ mode: () => 'off', loadG: async () => fakeG() })
    const root = document.documentElement
    root.dataset.motion = 'off'
    root.dataset.scheme = 'light'
    root.setAttribute('data-astro-transition', 'forward')
    const ev = Object.assign(new Event('astro:before-swap'), {
      swap: () => {
        for (const a of Array.from(root.attributes)) root.removeAttribute(a.name)
        root.dataset.scheme = 'dark' // a value the new document sets wins
      },
    })
    document.dispatchEvent(ev)
    ;(ev as unknown as { swap: () => void }).swap()
    expect(root.dataset.motion).toBe('off')
    expect(root.dataset.scheme).toBe('dark')
    expect(root.hasAttribute('data-astro-transition')).toBe(false)
    r.uninstall()
  })
})

// ---- the other page transitions (mockups js/choreo.js › CONCEPTS radiate, scan, deal, blocks) ----------------
describe('page transitions', () => {
  // rects from data-x / data-y / data-h (px), 100 px wide; a 1000 × 1000 viewport
  const geoAt: Geometry = {
    rect: (el) => {
      const d = (el as HTMLElement).dataset ?? {}
      const x = Number(d.x ?? 0)
      const y = Number(d.y ?? 0)
      const h = Number(d.h ?? 20)
      return { top: y, left: x, width: 100, height: h, bottom: y + h, right: x + 100 } as DOMRect
    },
    viewport: () => ({ w: 1000, h: 1000 }),
    shown: () => true,
    paints: () => false,
  }
  const blocks = (specs: [x: number, y: number, h?: number][]) => {
    const main = document.createElement('main')
    for (const [x, y, h] of specs) {
      const d = document.createElement('div')
      d.dataset.reveal = 'card'
      Object.assign(d.dataset, { x: String(x), y: String(y), h: String(h ?? 20) })
      d.textContent = `${x},${y}`
      main.append(d)
    }
    document.body.replaceChildren(main)
    return main
  }
  const tweensOf = (G: ReturnType<typeof fakeG>) => G.made.at(-1)!.tweens
  const label = (t: { targets: () => unknown[] }) => (t.targets()[0] as HTMLElement).textContent

  it('offers the mockup’s six, and a mirror or an explicit exit for each', () => {
    expect(CONCEPT_KEYS).toEqual(['cascade', 'radiate', 'scan', 'deal', 'blocks', 'none'])
    expect(overlapOf('scan')).toBe(0)
    for (const c of ['cascade', 'radiate', 'deal', 'blocks'] as const)
      expect(overlapOf(c)).toBe(TIME.enterAfterExit)
    const main = blocks([[0, 0]])
    for (const [c, mirror] of [
      ['cascade', true],
      ['radiate', true],
      ['blocks', true],
      ['scan', false],
      ['deal', false],
    ] as const) {
      const ex = exitTimeline(fakeG(), main, { concept: c, geo: geoAt })
      expect(isMirror(ex)).toBe(mirror)
      expect(ex.timeScale()).toBe(mirror ? TIME.exitScale : 1)
    }
  })

  it('radiate: each block waits by its distance from the click and drifts from it', () => {
    const main = blocks([
      [900, 900, 200],
      [0, 0],
      [450, 450],
    ])
    const G = fakeG()
    enterTimeline(G, main, { concept: 'radiate', geo: geoAt, origin: { x: 50, y: 10 } })
    const tw = tweensOf(G)
    const at = Object.fromEntries(tw.map((t) => [label(t), t.at as number]))
    expect(at['0,0']).toBeCloseTo(0)
    expect(at['900,900']).toBeCloseTo(0.36) // the farthest starts last
    expect(at['450,450']).toBeGreaterThan(0)
    expect(at['450,450']).toBeLessThan(0.36)
    const far = tw.find((t) => label(t) === '900,900')!.vars
    expect(far.x).toBeCloseTo((50 - 950) * 0.05) // pulled back toward the origin
    expect(far.scale).toBe(0.97) // large blocks scale less …
    expect(tw.find((t) => label(t) === '0,0')!.vars).toMatchObject({ scale: 0.9, ease: 'back.out(1.4)' }) // … small ones overshoot
    // no click (a hard load): the origin is the upper middle of the viewport (500, 333)
    const G2 = fakeG()
    enterTimeline(G2, main, { concept: 'radiate', geo: geoAt })
    const at2 = Object.fromEntries(tweensOf(G2).map((t) => [label(t), t.at as number]))
    expect(at2['450,450']).toBeLessThan(at2['0,0']!)
    expect(at2['900,900']).toBeCloseTo(0.36)
  })

  it('scan: the band sweeps down (up going back), switching blocks off and on as it passes', () => {
    const main = blocks([
      [0, 980],
      [0, 0],
      [0, 480],
    ])
    const G = fakeG()
    enterTimeline(G, main, { concept: 'scan', geo: geoAt })
    const at = Object.fromEntries(tweensOf(G).map((t) => [label(t), t.at as number]))
    expect(at['0,0']).toBeCloseTo(0.004)
    expect(at['0,480']).toBeCloseTo(0.196)
    expect(at['0,980']).toBeCloseTo(0.396)
    expect(tweensOf(G)[0]!.vars).toMatchObject({ filter: 'brightness(1.9)', y: 4, duration: 0.34 })
    const back = fakeG()
    enterTimeline(back, main, { concept: 'scan', geo: geoAt, dir: 'back' })
    const bat = Object.fromEntries(tweensOf(back).map((t) => [label(t), t.at as number]))
    expect(bat['0,980']).toBeLessThan(bat['0,0']!)
    expect(tweensOf(back)[0]!.vars.y).toBe(-4)
    // the exit: each block switches off just before the band reaches it, and the band runs from the top
    const band = document.createElement('div')
    const ex = fakeG()
    exitTimeline(ex, main, { concept: 'scan', geo: geoAt, band })
    const tw = tweensOf(ex)
    const bandTw = tw.find((t) => t.targets()[0] === band)!
    expect(bandTw.at).toBe(0)
    expect(bandTw.vars).toMatchObject({ opacity: 0.95, y: 0, to: { opacity: 0, y: 900, duration: 0.44 } })
    expect(tw.find((t) => label(t) === '0,480')!.at).toBeCloseTo(0.156)
    expect(tw.find((t) => label(t) === '0,0')!.at).toBe(0)
  })

  it('deal: dealt in reading order from the edges, from below (above going back); the old page recedes', () => {
    const main = blocks([
      [0, 500, 200],
      [0, 0],
    ])
    const G = fakeG()
    enterTimeline(G, main, { concept: 'deal', geo: geoAt })
    const [t] = tweensOf(G)
    expect(t!.targets().map((e) => (e as HTMLElement).textContent)).toEqual(['0,0', '0,500'])
    expect(t!.vars.stagger).toEqual({ each: 0.03, from: 'edges' })
    const y = t!.vars.y as (i: number, el: Element) => number
    expect(y(0, main.children[1]!)).toBe(10) // small things travel less
    expect(y(0, main.children[0]!)).toBe(22)
    const back = fakeG()
    enterTimeline(back, main, { concept: 'deal', geo: geoAt, dir: 'back' })
    expect((tweensOf(back)[0]!.vars.y as (i: number, el: Element) => number)(0, main.children[0]!)).toBe(-22)
    const ex = fakeG()
    exitTimeline(ex, main, { concept: 'deal', geo: geoAt })
    expect(tweensOf(ex)[0]!.vars).toMatchObject({ opacity: 0, scale: 0.965, y: -6 })
    expect((tweensOf(ex)[0]!.vars.stagger as { from: string }).from).toBe('center')
  })

  it('blocks: stepped wipes in reading order, in the direction of travel', () => {
    const main = document.createElement('main')
    main.innerHTML = '<h1 data-y="0">t</h1><table><tbody><tr data-y="40"><td>a</td></tr></tbody></table>'
    document.body.replaceChildren(main)
    const G = fakeG()
    enterTimeline(G, main, { concept: 'blocks', geo: geoAt })
    const [title, rows] = tweensOf(G)
    expect(title!.vars).toMatchObject({ clipPath: 'inset(0% 100% 0% 0%)', ease: 'steps(4)', duration: 0.36 })
    expect(rows!.at).toBeCloseTo(0.36 * TIME.overlap)
    const back = fakeG()
    enterTimeline(back, main, { concept: 'blocks', geo: geoAt, dir: 'back' })
    expect(tweensOf(back)[0]!.vars.clipPath).toBe('inset(0% 0% 0% 100%)')
    const tr = tweensOf(back).find((t) => (t.vars.data as { role: string }).role === 'row')
    if (tr) expect(tr.vars).toMatchObject({ duration: 0.24, stagger: { each: 0.018, from: 'start' } })
  })

  it('none animates nothing', () => {
    const main = blocks([[0, 0]])
    const G = fakeG()
    enterTimeline(G, main, { concept: 'none', geo: geoAt })
    exitTimeline(G, main, { concept: 'none', geo: geoAt })
    expect(G.made.every((t) => t.tweens.length === 0)).toBe(true)
  })

  const nav = (type: string, extra: Record<string, unknown> = {}) => Object.assign(new Event(type), extra)
  async function navigate(concept: Concept, mode: 'full' | 'reduced' | 'off' = 'full', before?: () => void) {
    const main = blocks([
      [0, 0],
      [600, 600],
    ])
    const G = fakeG()
    let t = 0
    const r = installChoreoRouter({
      mode: () => mode,
      concept: () => concept,
      loadG: async () => G,
      geo: geoAt,
      now: () => t,
      later: () => 0,
    })
    before?.()
    const prep = nav('astro:before-preparation', { direction: 'forward', loader: async () => {} })
    const orig = (prep as unknown as { loader: unknown }).loader
    document.dispatchEvent(prep)
    const wrapped = (prep as unknown as { loader: () => Promise<void> }).loader
    if (wrapped !== orig) await wrapped()
    const exit = r.exiting()
    const swap = nav('astro:before-swap', {
      swap: () =>
        document.body.replaceChildren(
          blocks([
            [0, 0],
            [600, 600],
          ]),
        ),
    })
    document.dispatchEvent(swap)
    ;(swap as unknown as { swap: () => void }).swap()
    t = 50
    document.dispatchEvent(nav('astro:page-load'))
    await new Promise((res) => setTimeout(res, 0))
    const out = { G, exit, enter: r.current(), main, wrapped: wrapped !== orig }
    r.uninstall()
    return out
  }

  it('router: scan plays its own exit forward with the band, and the enter starts with it', async () => {
    const { G, exit } = await navigate('scan')
    const ex = exit as unknown as FakeTl
    expect(ex.state).toContain('play')
    expect(ex.state).not.toContain('reverse')
    const band = document.querySelector('body > .scanline') // carried over the body swap
    expect(band?.getAttribute('aria-hidden')).toBe('true')
    expect(ex.tweens.some((t) => t.targets()[0] === band)).toBe(true)
    expect(G.delayedCall.mock.calls.at(-1)![0]).toBe(0) // overlap 0: no wait
  })

  it('router: deal recedes forward; radiate grows from the click', async () => {
    const deal = await navigate('deal')
    expect((deal.exit as unknown as FakeTl).state).toContain('play')
    const rad = await navigate('radiate', 'full', () =>
      document.dispatchEvent(Object.assign(new Event('pointerdown'), { clientX: 650, clientY: 610 })),
    )
    expect((rad.exit as unknown as FakeTl).state).toContain('reverse')
    const enter = rad.G.made.at(-1)!.tweens
    const near = enter.find((t) => label(t) === '600,600')!
    const far = enter.find((t) => label(t) === '0,0')!
    expect(near.at).toBeCloseTo(0)
    expect(far.at).toBeCloseTo(0.36)
  })

  it('router: reduced fades whatever the concept (as cascade), off and none leave navigation alone', async () => {
    for (const c of ['radiate', 'scan', 'deal', 'blocks'] as const) {
      const red = await navigate(c, 'reduced')
      expect(red.enter).toBeNull()
      expect(red.G.fromTo).toHaveBeenCalledWith(
        expect.anything(),
        { opacity: 0 },
        expect.objectContaining({ opacity: 1, duration: TIME.reducedFade }),
      )
      expect(red.G.made).toEqual([]) // no timeline at all
    }
    for (const [c, m] of [
      ['scan', 'off'],
      ['none', 'full'],
    ] as const) {
      const r = await navigate(c, m)
      expect(r.wrapped).toBe(false)
      expect(r.G.made).toEqual([])
    }
  })

  it('origin: a recent click, else the link’s centre, else none', () => {
    const a = document.createElement('a')
    a.dataset.x = '100'
    a.dataset.y = '200'
    expect(originOf({ x: 1, y: 2, at: 1000 }, a, 1200, geoAt)).toEqual({ x: 1, y: 2 })
    expect(originOf({ x: 1, y: 2, at: 0 }, a, 5000, geoAt)).toEqual({ x: 150, y: 210 })
    expect(originOf(null, undefined, 0, geoAt)).toBeNull()
    const band = ensureBand(document)
    expect(ensureBand(document)).toBe(band)
    expect(band.hasAttribute('data-persist')).toBe(true)
  })
})

describe('animation speed (qol #15)', () => {
  const nav = (type: string, extra: Record<string, unknown> = {}) => Object.assign(new Event(type), extra)
  const run = async (mode: 'full' | 'reduced', speed: number) => {
    page()
    const G = fakeG()
    const waits: number[] = []
    const r = installChoreoRouter({
      mode: () => mode,
      speed: () => speed,
      loadG: async () => G,
      geo: geo(),
      now: () => 0,
      later: (_fn, ms) => waits.push(ms),
    })
    const prep = nav('astro:before-preparation', { direction: 'forward', loader: async () => {} })
    document.dispatchEvent(prep)
    await (prep as unknown as { loader: () => Promise<void> }).loader()
    const exit = G.made.at(-1)
    const swap = nav('astro:before-swap', {
      swap: () => {
        document.body.innerHTML = '<main><h1>Next</h1><p>new</p><p>more</p></main>'
      },
    })
    document.dispatchEvent(swap)
    ;(swap as unknown as { swap: () => void }).swap()
    document.dispatchEvent(nav('astro:page-load'))
    await vi.waitFor(() => expect(mode === 'full' ? G.delayedCall : G.fromTo).toHaveBeenCalled())
    r.uninstall()
    return { G, exit, enter: G.made.at(-1), waits }
  }
  it('scales the exit and the enter as one time scale, and stretches the hard caps', async () => {
    const slow = await run('full', 2)
    expect(slow.exit!.timeScale()).toBeCloseTo(TIME.exitScale / 2)
    expect(slow.enter!.timeScale()).toBeCloseTo(0.5)
    expect(slow.waits).toContain(TIME.ghostMax * 2000)
    // the enter still starts at its share of the (now longer) exit, in real seconds
    expect(slow.G.delayedCall.mock.calls.at(-1)![0]).toBeCloseTo((1 / (TIME.exitScale / 2)) * 0.5)
    const fast = await run('full', 0.5)
    expect(fast.exit!.timeScale()).toBeCloseTo(TIME.exitScale * 2)
    expect(fast.enter!.timeScale()).toBeCloseTo(2)
    // never shorter than the normal cap: a fast setting must not cut a slow page short
    expect(fast.waits).toContain(TIME.ghostMax * 1000)
    const normal = await run('full', 1)
    expect(normal.exit!.timeScale()).toBeCloseTo(TIME.exitScale)
    expect(normal.enter!.timeScale()).toBe(1)
  })
  it('reduced motion wins: its short fade is not scaled', async () => {
    const r = await run('reduced', 2)
    expect(r.G.fromTo).toHaveBeenCalledWith(
      expect.anything(),
      { opacity: 0 },
      expect.objectContaining({ duration: TIME.reducedFade }),
    )
    expect(r.G.made).toEqual([])
  })
  it('a bad multiplier is normal speed; the lateral slide scales too', async () => {
    const bad = await run('full', Number.NaN)
    expect(bad.enter!.timeScale()).toBe(1)
    const G = fakeG()
    const main = document.createElement('main')
    main.innerHTML = '<nav class="tabs"><a>a</a></nav><section>body</section>'
    expect((lateralEnter(G, main, 1, 1.5) as unknown as FakeTl).timeScale()).toBeCloseTo(1 / 1.5)
    expect((lateralExit(G, main, 1, 0.5) as unknown as FakeTl).timeScale()).toBe(2)
    expect((enterTimeline(G, main, { geo: geo(), speed: 2 }) as unknown as FakeTl).timeScale()).toBe(0.5)
    const sc = exitTimeline(G, main, { geo: geo(), concept: 'scan', speed: 2 }) as unknown as FakeTl
    expect(sc.timeScale()).toBe(0.5)
  })
})

describe('an enter that ends without onComplete', () => {
  it('is over once it has played to its end (a late island shortened it under the playhead)', async () => {
    page()
    const G = fakeG()
    const r = installChoreoRouter({ mode: () => 'full', loadG: async () => G, geo: geo(), later: () => 0 })
    document.dispatchEvent(Object.assign(new Event('astro:page-load')))
    await vi.waitFor(() => expect(G.delayedCall).toHaveBeenCalled())
    const tl = G.made.at(-1)!
    let prog = 0.5
    tl.paused = () => false
    tl.progress = () => prog
    expect(r.current()).toBe(tl)
    prog = 1 // its onComplete never fired
    expect(r.current()).toBeNull()
    r.uninstall()
  })
})

describe('an enter waits for an island that replaces the static view', () => {
  const run = async () => {
    document.body.innerHTML =
      '<main><h1>Relays</h1><div data-relays-island><table data-static-relays><tr><td>a</td></tr></table></div></main>'
    const G = fakeG()
    const timers: (() => void)[] = []
    const r = installChoreoRouter({
      mode: () => 'full',
      loadG: async () => G,
      geo: geo(),
      later: (fn) => timers.push(fn),
      awaitIslands: '[data-static-relays]',
    })
    document.dispatchEvent(new Event('astro:page-load'))
    await vi.waitFor(() => expect(G.made.length).toBe(1))
    await Promise.resolve()
    return { G, timers, r, first: G.made[0]! }
  }
  it('starts on the island’s view once it mounts (rebuilt), not on the static stand-in', async () => {
    const { G, r, first } = await run()
    expect(G.delayedCall).not.toHaveBeenCalled()
    const host = document.querySelector<HTMLElement>('[data-relays-island]')!
    host.innerHTML = '<div class="viewhost" data-view="cards"><div class="card">c</div></div>'
    expect(adoptLate(host)).toBe(true)
    expect(first.state).toContain('kill') // rebuilt on the live DOM
    expect(G.delayedCall).toHaveBeenCalledTimes(1)
    expect(G.made.at(-1)!.state).toContain('play')
    r.uninstall()
  })
  it('an island that keeps the stand-in (or another island) doesn’t release it; a stale cap is ignored', async () => {
    const { G, timers, r } = await run()
    const other = document.createElement('div')
    document.querySelector('main')!.append(other)
    adoptLate(other)
    expect(G.delayedCall).not.toHaveBeenCalled()
    // a second navigation: the first one's cap must not start it
    document.dispatchEvent(new Event('astro:page-load'))
    await vi.waitFor(() => expect(G.made.length).toBeGreaterThan(1))
    await Promise.resolve()
    const calls = G.delayedCall.mock.calls.length
    timers[0]!()
    expect(G.delayedCall.mock.calls.length).toBe(calls)
    timers.at(-1)!()
    expect(G.delayedCall.mock.calls.length).toBe(calls + 1)
    r.uninstall()
  })
  it('never waits past the cap', async () => {
    const { G, timers, r } = await run()
    timers.forEach((f) => f())
    expect(G.delayedCall).toHaveBeenCalledTimes(1)
    expect(G.made.at(-1)!.state).toContain('play')
    r.uninstall()
  })
})
