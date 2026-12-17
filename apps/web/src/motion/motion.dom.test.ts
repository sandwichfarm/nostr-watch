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
  type Geometry,
} from './choreo'
import { adoptLate, dirOf, freeze, installChoreoRouter } from './router'
import { lateralEnter, lateralExit, lateralParts, lateralSign, SLIDE_PX } from './lateral'
import { changedKeys, createFlasher, FIELD_CLASS, ROW_CLASS, STATIC_CLASS } from './flash'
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
    ] as const) {
      const d = document.createElement('div')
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
    expect(main.classList.contains('choreo-ghost')).toBe(true)
    expect(main.style.position).toBe('fixed')
    const exitTl = G.made.at(-1)!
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
    expect(document.body.contains(main)).toBe(true)
    t = 100
    document.dispatchEvent(nav('astro:page-load'))
    await vi.waitFor(() => expect(G.delayedCall).toHaveBeenCalled())
    const wait = G.delayedCall.mock.calls.at(-1)![0] as number
    expect(wait).toBeCloseTo((1 / 1.8) * TIME.enterAfterExit - 0.1)
    expect(G.made.at(-1)!.state).toContain('play')
    expect(document.activeElement?.textContent).toBe('Relay')
    exitTl.cbs.onReverseComplete!()
    expect(document.body.contains(main)).toBe(false)
    timers.forEach((f) => f())
    G.made.at(-1)!.cbs.onComplete!()
    expect(r.current()).toBeNull()
    r.uninstall()
  })
  it('interrupts, fades in reduced mode, and stays out of the way when off', async () => {
    page()
    const G = fakeG()
    const r = installChoreoRouter({ mode: () => 'reduced', loadG: async () => G, geo: geo(), later: () => 0 })
    const prep = nav('astro:before-preparation', { direction: 'back', loader: async () => {} })
    document.dispatchEvent(prep)
    await (prep as unknown as { loader: () => Promise<void> }).loader()
    expect(G.to).toHaveBeenCalled()
    document.body.insertAdjacentHTML('beforeend', '<main><h1>x</h1></main>')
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
  it('reduced = static highlight, off = nothing, detached rows skipped', () => {
    let mode: 'full' | 'reduced' | 'off' = 'reduced'
    const f = createFlasher({ mode: () => mode, frame: (fn) => fn(), later: () => 0 })
    const row = document.createElement('tr')
    document.body.append(row)
    f.flash(row)
    expect(row.classList.contains(STATIC_CLASS)).toBe(true)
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
    exitTl.cbs.onComplete!() // exit finished before the swap: the ghost stays until the swap
    expect(document.body.contains(main)).toBe(true)
    const swap = nav('astro:before-swap', { swap: () => (document.body.innerHTML = '') })
    document.dispatchEvent(swap)
    ;(swap as unknown as { swap: () => void }).swap()
    expect(document.body.contains(main)).toBe(false)
    tabPage(2)
    document.dispatchEvent(nav('astro:page-load'))
    await vi.waitFor(() => expect(G.delayedCall).toHaveBeenCalled())
    const en = G.made.at(-1)!
    expect(en.tweens.find((t) => (t.targets()[0] as Element).matches?.('.relay-body'))!.vars.x).toBe(SLIDE_PX)
    // a late island joins the running enter
    en.state.length = 0
    const late = document.createElement('div')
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
    const swap = nav('astro:before-swap', { swap: () => (document.body.innerHTML = '') })
    document.dispatchEvent(swap)
    ;(swap as unknown as { swap: () => void }).swap()
    expect(document.body.contains(main)).toBe(true)
    exitTl.cbs.onComplete!()
    expect(document.body.contains(main)).toBe(false)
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
