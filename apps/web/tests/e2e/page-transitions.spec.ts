import { expect, test, type Page } from '@playwright/test'

// Owner request (qol #1): every page type transitions in AND out with the mockups' chained cascade
// (.rewrite/mockups/js/choreo.js): nothing survives the swap on top of the new page, nothing pops in or out,
// and blocks arrive and leave one after another, never as one whole-page fade.
//
// How it is measured (test build, `?e2e` hook from layouts/motion-boot.ts):
// - The exit and the enter are SCRUBBED, not sampled: the first frame each timeline exists (exit) or starts
//   playing (enter), it is paused, stepped through 0…1 synchronously, measured, and put back, so frame hitches
//   can't fake or hide a pop. A block's visibility is the product of the inline opacity the choreography sets on
//   it and its ancestors (CSS animations don't count), and zero while scaled or clipped to nothing.
// - In real time, every frame: a new-page block that was shown and is then hidden again is a flash (it painted
//   before its enter), and the leaving page must be gone soon after its exit.
// - Settled: one <main>, no ghost, no block left hidden or offset.

const RELAY = '/relays/wss/2-25-5-92.sslip.io/'
const MONITOR = '/monitors/npub1nwza2nxyhjyx6crc97qdvahyr0rr0mf7e3ea9w664wkufxwk5dqqt8x00m/'
const OPERATOR = '/operators/npub1lqulkec5tx98yv7snk759tuzejtcr5865468fuvyrtuskhynpyush5qaf3/'

type PageType = { name: string; path: string; ready?: string }
const PAGES: PageType[] = [
  {
    name: 'relays · table',
    path: '/relays/',
    ready: '[data-relays-island] .viewhost[data-view="table"] tbody tr',
  },
  { name: 'relays · cards', path: '/relays/?view=cards', ready: '.viewhost[data-view="cards"] .card' },
  { name: 'relays · map', path: '/relays/?view=map', ready: '.viewhost[data-view="map"] .map' },
  {
    name: 'relays · globe',
    path: '/relays/?view=globe',
    ready: '.viewhost[data-view="globe"] .napplet-pane',
  },
  { name: 'relays · charts', path: '/relays/?view=charts', ready: '.viewhost[data-view="charts"] .panel' },
  { name: 'relay · overview', path: RELAY },
  { name: 'relay · checks', path: `${RELAY}checks/` },
  { name: 'relay · audit', path: `${RELAY}audit/` },
  { name: 'relay · info', path: `${RELAY}info/` },
  { name: 'relay · geo', path: `${RELAY}geo/` },
  { name: 'monitors', path: '/monitors/', ready: '.monitors-host table.dt tbody tr' },
  { name: 'monitor', path: MONITOR },
  { name: 'operators', path: '/operators/', ready: '.operators-host table.dt tbody tr' },
  { name: 'operator', path: OPERATOR },
  { name: 'software', path: '/software/', ready: '.software-host table.dt tbody tr' },
  { name: 'software item', path: '/software/strfry/' },
  { name: 'preferences', path: '/preferences/' },
  { name: 'sources', path: '/sources/' },
  { name: 'about', path: '/about/' },
  { name: '404', path: '/no-such-page/' },
]

const STEPS = 40

/** In-page instrumentation, installed before any page script (Playwright init scripts aren't subject to CSP). */
function instrument() {
  const w = window as any
  const own = (e: Element) => {
    const v = (e as HTMLElement).style?.opacity
    return v === '' || v == null ? 1 : Number(v)
  }
  /** what the choreography leaves visible of `el`: inline opacity down the tree, nothing when collapsed */
  const vis = (el: Element, cache: Map<Element, number>): number => {
    const r = el.getBoundingClientRect()
    if (r.width <= 1 || r.height <= 1) return 0
    const up = (e: Element | null): number => {
      if (!e) return 1
      if (cache.has(e)) return cache.get(e)!
      let o = own(e) * up(e.parentElement)
      if (e.matches('main:not(.choreo-ghost)') && document.documentElement.classList.contains('nw-pre-enter'))
        o = 0
      cache.set(e, o)
      return o
    }
    return up(el)
  }
  /** visible text and media blocks of a page, in the viewport, at most 400 */
  const leaves = (root: Element): Element[] => {
    const out: Element[] = []
    for (const el of Array.from(root.querySelectorAll('*'))) {
      if (out.length >= 400) break
      if (el.closest('[data-persist], .sr-only, noscript, template, script, style')) continue
      const media = el.matches('svg, img, canvas, input, select, button')
      const text = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent!.trim())
      if (!media && !text) continue
      if (el.closest('svg') && !el.matches('svg')) continue
      const r = el.getBoundingClientRect()
      if (
        r.width <= 1 ||
        r.height <= 1 ||
        r.bottom <= 0 ||
        r.top >= innerHeight ||
        r.right <= 0 ||
        r.left >= innerWidth
      )
        continue
      if (getComputedStyle(el).visibility === 'hidden') continue
      out.push(el)
    }
    return out
  }
  const label = (el: Element) =>
    `${el.tagName.toLowerCase()}.${String(el.getAttribute('class') ?? '')
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .join('.')} "${(el.textContent || '').trim().slice(0, 24)}"`
  /** step a timeline through its span; returns per-leaf visibility per step, then puts it back as it was */
  const scrub = (tl: any, root: Element, reverse: boolean) => {
    const ls = leaves(root)
    const t0 = tl.time()
    const wasPaused = tl.paused()
    tl.pause()
    const D = tl.duration()
    const steps: number[][] = []
    const rootOp: number[] = []
    for (let k = 0; k <= 40; k++) {
      tl.time(reverse ? D * (1 - k / 40) : D * (k / 40), true)
      const cache = new Map<Element, number>()
      steps.push(ls.map((el) => Math.round(vis(el, cache) * 1000) / 1000))
      rootOp.push(own(root))
    }
    tl.time(t0, true)
    if (!wasPaused) tl.resume()
    // the choreography's block each leaf belongs to (several leaves of one block move together by design)
    const ids = new Map<Element | null, number>()
    const unit = ls.map((el) => {
      const u = el.closest('[data-reveal], [data-reveal-auto]')
      if (!ids.has(u)) ids.set(u, ids.size)
      return ids.get(u)!
    })
    return { labels: ls.map(label), unit, steps, rootOp, seconds: D / Math.abs(tl.timeScale() || 1) }
  }
  w.__tx = {
    arm() {
      const c = w.__nwChoreo
      const st: any = (w.__tx.state = {
        exit: null,
        enter: null,
        flashes: [] as string[],
        popOuts: [] as string[],
        ghostSeen: 0,
        ghostGone: 0,
        frames: 0,
        t0: performance.now(),
      })
      const seen = new WeakMap<Element, number>() // highest visibility a new-page block has had
      const old = document.querySelector('main:not(.choreo-ghost)')
      let prevGhost = new Map<Element, number>()
      let lastT = 0
      const tick = () => {
        st.frames++
        const now = performance.now() - st.t0
        const ex = c.exiting?.()
        const ghost = document.querySelector('main.choreo-ghost')
        if (ex && ghost && !st.exit)
          st.exit = { ...scrub(ex, ghost, ex.data === 'mirror'), mirror: ex.data === 'mirror' }
        if (ghost && !st.ghostSeen) st.ghostSeen = now
        // pop-out: a block of the leaving page that was fully on screen is gone the next frame (torn out, or the
        // page removed before its exit ended); only judged across a normal frame gap
        const gap = now - lastT
        lastT = now
        const cache0 = new Map<Element, number>()
        const nowGhost = new Map<Element, number>()
        if (ghost) for (const el of leaves(ghost)) nowGhost.set(el, vis(el, cache0))
        if (gap < 50)
          for (const [el, v] of prevGhost)
            if (v >= 0.9 && !(ghost && ghost.contains(el)) && st.popOuts.length < 20)
              st.popOuts.push(`${Math.round(now)}ms ${label(el)}`)
        prevGhost = nowGhost
        if (!ghost && st.ghostSeen && !st.ghostGone) st.ghostGone = now
        const main = document.querySelector('main:not(.choreo-ghost)')
        const en = c.current?.()
        if (main && main !== old) {
          if (en && !en.paused() && !st.enter) st.enter = scrub(en, main, false)
          const cache = new Map<Element, number>()
          for (const el of leaves(main)) {
            const v = vis(el, cache)
            const hi = seen.get(el) ?? 0
            if (hi >= 0.9 && v <= 0.1 && st.flashes.length < 20)
              st.flashes.push(`${Math.round(now)}ms ${label(el)}`)
            if (v > hi) seen.set(el, v)
          }
        }
        if (now < 4000) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    },
    settled() {
      const c = w.__nwChoreo
      const mains = document.querySelectorAll('main')
      const main = document.querySelector('main:not(.choreo-ghost)')
      const cache = new Map<Element, number>()
      const hidden = main ? leaves(main).filter((el) => vis(el, cache) < 0.95) : []
      const styled = main
        ? Array.from(main.querySelectorAll<HTMLElement>('[data-reveal], [data-reveal-auto]')).filter((el) =>
            /opacity|transform|clip-path|translate/.test(el.getAttribute('style') ?? ''),
          )
        : []
      return {
        mains: mains.length,
        ghosts: document.querySelectorAll('.choreo-ghost').length,
        preEnter: document.documentElement.classList.contains('nw-pre-enter'),
        running: !!c?.current?.() || !!c?.exiting?.(),
        hidden: hidden.slice(0, 10).map(label),
        styled: styled.slice(0, 10).map(label),
      }
    },
  }
}

type Scrub = {
  labels: string[]
  unit: number[]
  steps: number[][]
  rootOp: number[]
  seconds: number
  mirror?: boolean
}
type State = {
  exit: Scrub | null
  enter: Scrub | null
  flashes: string[]
  popOuts: string[]
  ghostSeen: number
  ghostGone: number
  frames: number
}

/** per leaf: the first step at which it has crossed half of its full visibility (arrival or departure) */
function crossings(s: Scrub, leaving: boolean): { step: number[]; full: number[] } {
  const n = s.labels.length
  const full = Array.from({ length: n }, (_, i) => (leaving ? s.steps[0]![i]! : s.steps[STEPS]![i]!))
  const step = full.map((f, i) => {
    for (let k = 0; k <= STEPS; k++) {
      const v = s.steps[k]![i]!
      if (leaving ? v < f / 2 : v >= f / 2) return k
    }
    return -1
  })
  return { step, full }
}

/** A chain, not one block: blocks cross at several distinct moments and no single moment takes most of them. */
function expectChained(s: Scrub, leaving: boolean, what: string) {
  const { step, full } = crossings(s, leaving)
  const moving = step.map((k, i) => i).filter((i) => step[i]! >= 0 && full[i]! > 0.5)
  if (moving.length < 4) return
  // count blocks (one leaf each) when the page has enough of them, else leaves
  const blocks = new Map<number, number>()
  for (const i of moving) if (!blocks.has(s.unit[i]!)) blocks.set(s.unit[i]!, i)
  const counted = (blocks.size >= 4 ? [...blocks.values()] : moving).map((i) => step[i]!)
  const by = new Map<number, number>()
  for (const k of counted) by.set(k, (by.get(k) ?? 0) + 1)
  const [topStep, topN] = [...by].sort((a, b) => b[1] - a[1])[0]!
  const top = topN / counted.length
  const together = s.labels.filter((_, i) => step[i] === topStep).slice(0, 6)
  expect(by.size, `${what}: blocks cross at ${by.size} distinct moments`).toBeGreaterThanOrEqual(3)
  expect(
    top,
    `${what}: ${Math.round(top * 100)}% of blocks move as one: ${together.join(', ')}`,
  ).toBeLessThanOrEqual(0.6)
  expect(Math.min(...s.rootOp), `${what}: the whole page is faded as one`).toBe(1)
}

function expectExit(s: Scrub | null, what: string) {
  expect(s, `${what}: an exit ran`).not.toBeNull()
  const ex = s!
  expect(ex.labels.length, `${what}: the leaving page had blocks`).toBeGreaterThan(0)
  const start = ex.steps[0]!
  const end = ex.steps[STEPS]!
  // nothing survives: whatever was on screen has left by the end of the exit, so the ghost's removal shows nothing
  const survivors = ex.labels.filter((_, i) => start[i]! > 0.5 && end[i]! > 0.05)
  expect(survivors, `${what}: blocks still visible when the leaving page is removed`).toEqual([])
  expect(ex.seconds, `${what}: the leaving page lingers`).toBeLessThan(1.6)
  expectChained(ex, true, `${what} (exit)`)
}

function expectEnter(s: Scrub | null, what: string) {
  expect(s, `${what}: an enter ran`).not.toBeNull()
  const en = s!
  expect(en.labels.length, `${what}: the new page has blocks`).toBeGreaterThan(0)
  const start = en.steps[0]!
  const end = en.steps[STEPS]!
  // no pop-in: every block is hidden when the enter starts and is brought in by it
  const early = en.labels.filter((_, i) => start[i]! > 0.05 && end[i]! > 0.5)
  expect(early, `${what}: blocks shown before their turn (outside the choreography)`).toEqual([])
  expectChained(en, false, `${what} (enter)`)
}

async function settle(page: Page, ready?: string) {
  await page.waitForFunction(() => !!(window as any).__nwChoreo)
  if (ready) await page.locator(ready).first().waitFor({ state: 'attached', timeout: 15_000 })
  await expect
    .poll(async () => page.evaluate(() => (window as any).__tx.settled()), { timeout: 8000 })
    .toMatchObject({ mains: 1, ghosts: 0, preEnter: false, running: false })
}

/** Soft-navigate through a real link click (Astro's ClientRouter), recording the transition. */
async function go(page: Page, path: string, ready?: string, click?: () => Promise<void>): Promise<State> {
  await page.evaluate((href) => {
    document.getElementById('tx-link')?.remove()
    const a = document.createElement('a')
    a.id = 'tx-link'
    a.href = href
    a.textContent = 'go'
    // in the persistent header (never animated), clickable above everything
    a.style.cssText = 'position:fixed;top:4px;left:50%;z-index:2147483647;font-size:10px'
    document.querySelector('[data-persist]')?.append(a)
    ;(window as any).__tx.arm()
  }, path)
  await (click ? click() : page.locator('#tx-link').click())
  await page.waitForURL((u) => `${u.pathname}${u.search}` === path)
  await settle(page, ready)
  const s = (await page.evaluate(() => (window as any).__tx.state)) as State
  const after = await page.evaluate(() => (window as any).__tx.settled())
  expect(after.hidden, `${path}: blocks left hidden after the transition`).toEqual([])
  expect(after.styled, `${path}: blocks left with choreography styles`).toEqual([])
  return s
}

test.describe('page transitions: chained in and out, no survivors, no pops (every page type)', () => {
  test.describe.configure({ timeout: 60_000 })
  test.use({ viewport: { width: 1440, height: 900 } })
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(instrument)
  })

  for (const p of PAGES) {
    test(`home ⇄ ${p.name}`, async ({ page }) => {
      await page.goto('/?e2e&motion=full')
      await settle(page)

      const into = await go(page, p.path, p.ready)
      expectExit(into.exit, `home → ${p.name}`)
      expectEnter(into.enter, `home → ${p.name}`)
      expect(into.flashes, `${p.name}: blocks painted before their enter`).toEqual([])
      expect(into.popOuts, `home: blocks of the leaving page vanish while visible`).toEqual([])
      expect(into.ghostGone - into.ghostSeen, `home → ${p.name}: the old page stays on screen`).toBeLessThan(
        2000,
      )

      const back = await go(page, '/')
      expectExit(back.exit, `${p.name} → home`)
      expectEnter(back.enter, `${p.name} → home`)
      expect(back.flashes, `home: blocks painted before their enter`).toEqual([])
      expect(back.popOuts, `${p.name}: blocks of the leaving page vanish while visible`).toEqual([])
      expect(back.ghostGone - back.ghostSeen, `${p.name} → home: the old page stays on screen`).toBeLessThan(
        2000,
      )
    })
  }

  test('relay tabs (lateral): the body slides, nothing survives or flashes', async ({ page }) => {
    await page.goto(`${RELAY}?e2e&motion=full`)
    await settle(page)
    for (const [path, label] of [
      [`${RELAY}checks/`, 'checks'],
      [`${RELAY}info/`, 'info'],
      [RELAY, 'overview'],
    ] as const) {
      const tab = page.locator('main:not(.choreo-ghost) nav.tabs a', { hasText: new RegExp(`^${label}`) })
      const s = await go(page, path, undefined, () => tab.click())
      expect(s.flashes, `${path}: blocks painted before their enter`).toEqual([])
      expect(s.ghostGone - s.ghostSeen, `${path}: the old page stays on screen`).toBeLessThan(1500)
    }
  })

  test('reduced motion: a short fade, the old page leaves at once', async ({ page }) => {
    await page.goto('/?e2e&motion=reduced')
    await settle(page)
    const s = await go(page, '/relays/', PAGES[0]!.ready)
    expect(s.ghostGone - s.ghostSeen).toBeLessThan(600)
    expect(s.flashes).toEqual([])
  })
})
