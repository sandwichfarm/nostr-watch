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

type PageType = { name: string; path: string; ready?: string; view?: string }
const PAGES: PageType[] = [
  {
    name: 'relays · table',
    view: 'table',
    path: '/relays/',
    ready: '[data-relays-island] .viewhost[data-view="table"] tbody tr',
  },
  {
    name: 'relays · cards',
    view: 'cards',
    path: '/relays/?view=cards',
    ready: '.viewhost[data-view="cards"] .card',
  },
  { name: 'relays · map', view: 'map', path: '/relays/?view=map', ready: '.viewhost[data-view="map"] .map' },
  {
    name: 'relays · globe',
    view: 'globe',
    path: '/relays/?view=globe',
    ready: '.viewhost[data-view="globe"] .napplet-pane',
  },
  {
    name: 'relays · charts',
    view: 'charts',
    path: '/relays/?view=charts',
    ready: '.viewhost[data-view="charts"] .panel',
  },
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
  // a row still hidden by the enter must paint nothing: collapsed table borders are drawn by the table, not
  // the row, so a hidden row's rule would show as an empty line
  const transparent = (c: string) => c === 'transparent' || /rgba?\([^)]*,\s*0\)$/.test(c)
  const paintsHidden = (row: HTMLTableRowElement) => {
    const t = row.closest('table')
    if (!t || getComputedStyle(t).borderCollapse !== 'collapse') return false
    for (const cell of Array.from(row.cells)) {
      const cs = getComputedStyle(cell)
      for (const side of ['Top', 'Bottom', 'Left', 'Right'] as const) {
        const wpx = parseFloat((cs as any)[`border${side}Width`])
        if (
          wpx > 0 &&
          (cs as any)[`border${side}Style`] !== 'none' &&
          !transparent((cs as any)[`border${side}Color`])
        )
          return true
      }
    }
    return false
  }
  const scrub = (tl: any, root: Element, reverse: boolean) => {
    const ls = leaves(root)
    const t0 = tl.time()
    const wasPaused = tl.paused()
    tl.pause()
    const D = tl.duration()
    const steps: number[][] = []
    const rootOp: number[] = []
    const rows = reverse
      ? []
      : Array.from(root.querySelectorAll<HTMLTableRowElement>('tbody tr')).filter((r) => {
          const b = r.getBoundingClientRect()
          return b.bottom > 0 && b.top < innerHeight && b.height > 1
        })
    const bare = new Set<string>()
    for (let k = 0; k <= 40; k++) {
      tl.time(reverse ? D * (1 - k / 40) : D * (k / 40), true)
      const cache = new Map<Element, number>()
      steps.push(ls.map((el) => Math.round(vis(el, cache) * 1000) / 1000))
      rootOp.push(own(root))
      const rc = new Map<Element, number>()
      for (const r of rows) if (vis(r, rc) < 0.05 && paintsHidden(r) && bare.size < 20) bare.add(label(r))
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
    return {
      labels: ls.map(label),
      unit,
      steps,
      rootOp,
      bare: [...bare],
      seconds: D / Math.abs(tl.timeScale() || 1),
    }
  }
  w.__tx = {
    arm() {
      const c = w.__nwChoreo
      const st: any = (w.__tx.state = {
        exit: null,
        enter: null,
        flashes: [] as string[],
        popOuts: [] as string[],
        reflows: [] as string[],
        relinked: [] as string[],
        drops: [] as string[],
        view: null as string | null,
        ghostSeen: 0,
        ghostGone: 0,
        frames: 0,
        t0: performance.now(),
      })
      // a stylesheet <link> taken out of <head> while the leaving page shows is fetched and parsed again when put
      // back: until then the leaving page renders without it (a re-flow, one frame or many under load)
      new MutationObserver((ms) => {
        if (!document.querySelector('main.choreo-ghost')) return
        for (const m of ms)
          for (const n of Array.from(m.removedNodes))
            if (n instanceof HTMLLinkElement && n.rel === 'stylesheet' && st.relinked.length < 20)
              st.relinked.push(n.getAttribute('href') ?? '')
      }).observe(document.head, { childList: true })
      const seen = new WeakMap<Element, number>() // highest visibility a new-page block has had
      const old = document.querySelector('main:not(.choreo-ghost)')
      let prevGhost = new Map<Element, number>()
      let prevAt = new Map<Element, string>() // where each visible ghost block was last frame
      const boxes = new Map<Element, string>() // the leaving page's layout when its exit began
      // layout box within the ghost, transform-free (offsets summed up to the ghost)
      const box = (el: Element) => {
        const h = el as HTMLElement
        let x = 0
        let y = 0
        for (
          let n: HTMLElement | null = h;
          n && !n.classList.contains('choreo-ghost');
          n = n.offsetParent as HTMLElement | null
        ) {
          x += n.offsetLeft
          y += n.offsetTop
        }
        return `${x},${y},${h.offsetWidth},${h.offsetHeight}`
      }
      // more than a 2 px shift (sub-pixel rounding of the frozen copy is not a re-flow)
      const moved = (a: string, b: string) => {
        const p = a.split(',').map(Number)
        return b
          .split(',')
          .map(Number)
          .some((v, i) => Math.abs(v - p[i]!) > 2)
      }
      let most = 0 // the most new-page blocks shown so far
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
        if (gap < 50) {
          // a block the new page replaces in the same place (a lateral move's shared head, its crumb) is no pop
          const kept = new Set<string>()
          const at = (el: Element) => {
            const r = el.getBoundingClientRect()
            return `${Math.round(r.left / 4)},${Math.round(r.top / 4)}`
          }
          const live = document.querySelector('main:not(.choreo-ghost)')
          let built = false
          for (const [el, v] of prevGhost) {
            if (v < 0.9 || (ghost && ghost.contains(el)) || st.popOuts.length >= 20) continue
            if (!built && live) {
              const cc = new Map<Element, number>()
              for (const n of leaves(live)) if (vis(n, cc) >= 0.9) kept.add(at(n))
              built = true
            }
            if (!kept.has(prevAt.get(el) ?? ''))
              st.popOuts.push(
                `${Math.round(now)}ms ${el.closest('.crumb, nav[aria-label="breadcrumb"]') ? 'crumb ' : ''}${label(el)}`,
              )
          }
        }
        prevAt = new Map()
        for (const [el, v] of nowGhost)
          if (v >= 0.9)
            prevAt.set(
              el,
              (() => {
                const r = el.getBoundingClientRect()
                return `${Math.round(r.left / 4)},${Math.round(r.top / 4)}`
              })(),
            )
        prevGhost = nowGhost
        // the leaving page keeps its layout to the end (no reflow when the new page's styles arrive)
        for (const el of nowGhost.keys()) {
          if (!(el instanceof HTMLElement)) continue
          const b = box(el)
          if (!boxes.has(el)) boxes.set(el, b)
          else if (moved(boxes.get(el)!, b) && st.reflows.length < 20) {
            st.reflows.push(`${Math.round(now)}ms ${label(el)} ${boxes.get(el)} → ${b}`)
            boxes.set(el, b)
          }
        }
        if (!ghost && st.ghostSeen && !st.ghostGone) st.ghostGone = now
        const main = document.querySelector('main:not(.choreo-ghost)')
        const en = c.current?.()
        if (main && main !== old) {
          if (en && !en.paused() && !st.enter) {
            st.enter = scrub(en, main, false)
            st.view = (main.querySelector('.viewhost') as HTMLElement | null)?.dataset.view ?? null
          }
          let shown = 0
          const cache = new Map<Element, number>()
          for (const el of leaves(main)) {
            const v = vis(el, cache)
            const hi = seen.get(el) ?? 0
            if (hi >= 0.9 && v <= 0.1 && st.flashes.length < 20)
              st.flashes.push(`${Math.round(now)}ms ${label(el)}`)
            if (v > hi) seen.set(el, v)
            if (v >= 0.9) shown++
          }
          // once arrived, blocks stay: content swapped in (an island) must not hide what was already shown
          if (most >= 10 && shown < most * 0.8 && st.drops.length < 20)
            st.drops.push(`${Math.round(now)}ms ${shown} of ${most} shown`)
          most = Math.max(most, shown)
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
        // when still running: never begun (paused at 0) or playing but never ending (diagnostics only)
        enter: (() => {
          const en = c?.current?.()
          return en
            ? `paused=${en.paused()} p=${en.progress().toFixed(3)} t=${en.time().toFixed(2)}/${en.duration().toFixed(2)}`
            : null
        })(),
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
  /** rows hidden by the enter that still paint a rule or background */
  bare: string[]
  seconds: number
  mirror?: boolean
}
type State = {
  exit: Scrub | null
  enter: Scrub | null
  flashes: string[]
  popOuts: string[]
  reflows: string[]
  relinked: string[]
  drops: string[]
  view: string | null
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
  expect(en.bare, `${what}: rows not yet entered paint their rules (empty lines)`).toEqual([])
}

/** What real time shows: no flash, no pop-out, no reflow of the leaving page, nothing un-shown, no lingering. */
function expectClean(s: State, what: string, linger = 2000) {
  expect(s.flashes, `${what}: blocks painted before their enter`).toEqual([])
  expect(s.popOuts, `${what}: blocks of the leaving page vanish while visible`).toEqual([])
  expect(s.reflows, `${what}: the leaving page re-flows during its exit`).toEqual([])
  expect(s.relinked, `${what}: the leaving page's stylesheets are taken out (and reloaded) mid-exit`).toEqual(
    [],
  )
  expect(s.drops, `${what}: blocks already shown are hidden again`).toEqual([])
  expect(s.ghostGone - s.ghostSeen, `${what}: the old page stays on screen`).toBeLessThan(linger)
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
      expectClean(into, `home → ${p.name}`)
      if (p.view) expect(into.view, `home → ${p.name}: the enter ran on the view`).toBe(p.view)

      const back = await go(page, '/')
      expectExit(back.exit, `${p.name} → home`)
      expectEnter(back.enter, `${p.name} → home`)
      expectClean(back, `${p.name} → home`)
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
      // the shared head stays; only the crumb's last segment changes with the tab (as in the mockups)
      s.popOuts = s.popOuts.filter((x) => !/^\d+ms crumb /.test(x))
      expectClean(s, `tab → ${label}`, 1500)
    }
  })

  test('reduced motion: a short fade, the old page leaves at once', async ({ page }) => {
    await page.goto('/?e2e&motion=reduced')
    await settle(page)
    const s = await go(page, '/relays/', PAGES[0]!.ready)
    expectClean(s, 'reduced: home → relays', 600)
  })

  // A next page slower than the exit: the leaving page has gone when it arrives. It must still be held hidden from
  // the swap until its enter applies the hidden state, never painted in full and then hidden (a flash).
  test('slow page: home → relays · table arrives after the exit has ended', async ({ page }) => {
    await page.goto('/?e2e&motion=full')
    await settle(page)
    await page.route('**/relays/', async (route) => {
      await new Promise((r) => setTimeout(r, 1800))
      await route.continue()
    })
    const s = await go(page, '/relays/', PAGES[0]!.ready)
    expectEnter(s.enter, 'home → relays (slow page)')
    expect(s.flashes, 'home → relays (slow page): blocks painted before their enter').toEqual([])
    expect(s.drops, 'home → relays (slow page): blocks already shown are hidden again').toEqual([])
  })

  // On a real network an island's data arrives while the enter is already playing: its blocks must join the
  // running chain in place of the static ones, never hiding what had already arrived.
  for (const p of [PAGES[0]!, PAGES.find((x) => x.name === 'monitors')!]) {
    test(`slow island data: home → ${p.name} joins the running enter`, async ({ page }) => {
      await page.route('**/data.json', async (route) => {
        await new Promise((r) => setTimeout(r, 900))
        await route.continue()
      })
      await page.goto('/?e2e&motion=full')
      await settle(page)
      const s = await go(page, p.path, p.ready)
      expectExit(s.exit, `home → ${p.name}`)
      expectEnter(s.enter, `home → ${p.name}`)
      expectClean(s, `home → ${p.name} (slow data)`)
    })
  }
})
