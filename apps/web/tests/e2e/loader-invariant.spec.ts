import { expect, test, type Page } from '@playwright/test'

// The loader must never sit over a page that is shown, and a page that has been shown must never hide and come in
// again. This has broken twice, each time through a different late piece: the next page's scripts (#1072: the loader
// stayed over the arriving page), then the animation library (it opened over the page being left, still in full
// view, until GSAP arrived). So these tests don't look at one mechanism: they delay each piece a navigation needs, and
// combinations of them, and check on every frame what the visitor sees.
//
// Unlike page-loader.spec.ts, nothing here waits for the choreography to be warm first: that wait hides the races.

type Trace = {
  /** the longest unbroken time (ms) with the loader at half opacity or more over fully shown rows */
  over: number
  overAt: string
  /** pages that were shown, hidden, then shown again within one navigation */
  replays: number
  /** the most opaque the loader has been: a run that never shows it proves nothing about it */
  loader: number
  frames: string[]
}

function instrument() {
  const w = window as any
  const t: Trace = (w.__inv = { over: 0, overAt: '', replays: 0, loader: 0, frames: [] })
  const opacity = (e: Element) => Number(getComputedStyle(e).opacity)
  /** a table row on screen, at full opacity, in a page that is itself shown */
  const shown = (main: Element | null) => {
    if (!main || opacity(main) < 0.9) return false
    for (const row of Array.from(main.querySelectorAll('tbody tr')).slice(0, 12)) {
      const r = row.getBoundingClientRect()
      if (r.height > 0 && r.top < innerHeight && opacity(row) > 0.9) return true
    }
    return false
  }
  let since = 0
  let at = ''
  let main: Element | null = null
  let phase: 'new' | 'shown' | 'hidden' = 'new'
  let last = ''
  // a click can land while the first page is still playing its own enter: what it had hidden is not a replay
  w.__invReset = () => {
    Object.assign(t, { over: 0, overAt: '', replays: 0, loader: 0 })
    t.frames.push('--- click')
    phase = 'new'
    since = 0
  }
  const tick = () => {
    const now = performance.now()
    const host = document.querySelector('[data-nw-loader]')
    const live = document.querySelector('main:not(.choreo-ghost)')
    const ld = host ? opacity(host) : 0
    const liveShown = shown(live)
    const ghostShown = Array.from(document.querySelectorAll('main.choreo-ghost')).some(shown)
    t.loader = Math.max(t.loader, ld)
    if (ld >= 0.5 && (liveShown || ghostShown)) {
      if (!since) {
        since = now
        at = `${liveShown ? 'page' : 'leaving copy'} at ${location.pathname}`
      }
      if (now - since > t.over) {
        t.over = now - since
        t.overAt = at
      }
    } else since = 0
    if (live !== main) {
      main = live
      phase = 'new'
    }
    if (liveShown) {
      if (phase === 'hidden') t.replays++
      phase = 'shown'
      // rows are replaced by the island in one task, so a shown page never has a frame without them
    } else if (phase === 'shown' && live) phase = 'hidden'
    const f = `${location.pathname} live=${liveShown} leaving=${ghostShown} loader=${ld.toFixed(1)}`
    if (f !== last) t.frames.push(`${Math.round(now)} ${(last = f)}`)
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

const DELAYED = {
  gsap: /\/_astro\/gsap\.[^/]*\.js/,
  router: /\/_astro\/motion-boot\.[^/]*\.js/,
  js: /\/_astro\/[^/]*\.js/,
  data: /\/data\.json$/,
  html: /\/(relays|monitors)\/(\?.*)?$/,
} as const
type Slow = Partial<Record<keyof typeof DELAYED, number>>

/** Delay the given pieces. HTML is delayed for soft navigations only, so the first page still loads at once. */
async function slow(page: Page, delays: Slow) {
  for (const [what, ms] of Object.entries(delays) as [keyof Slow, number][])
    await page.route(DELAYED[what], async (route) => {
      if (what === 'html' && route.request().resourceType() !== 'fetch') return route.fallback()
      await new Promise((r) => setTimeout(r, ms))
      await route.fallback().catch(() => {}) // the page may be gone
    })
}

/** Click through to `path`. Only what follows the click counts: a hard load plays its own enter first. */
async function go(page: Page, path: string) {
  await page.evaluate(() => (window as any).__invReset())
  await link(page, path).click()
}

const link = (page: Page, path: string) => page.locator(`.shell-header .nav a[href="${path}"]`)
/** the interactive table of a page: it replaces the static one */
const table = (page: Page, path: string) =>
  path === '/relays/'
    ? page.locator('main:not(.choreo-ghost) [data-testid="relays-scroll"] tbody tr[data-key]').first()
    : page.locator(
        'main:not(.choreo-ghost) [data-table-island-host="monitors"]:not(:has([data-static-table])) .dt',
      )

async function settled(page: Page, path: string) {
  await page.waitForURL((u) => u.pathname === path)
  await expect(table(page, path)).toBeVisible({ timeout: 20_000 })
  await expect(page.locator('[data-nw-loader]')).toHaveCount(0)
  await expect(page.locator('.choreo-ghost')).toHaveCount(0)
  await page.waitForTimeout(600) // anything that would still play the page again
}

async function check(page: Page, loaderExpected?: boolean) {
  const t = await page.evaluate(() => (window as any).__inv as Trace)
  const trace = t.frames.join('\n')
  // the arrival is a crossfade: the loader is past half within a few frames of the first row
  expect(t.over, `loader over the ${t.overAt}\n${trace}`).toBeLessThan(120)
  expect(t.replays, `a shown page hid and came in again\n${trace}`).toBe(0)
  if (loaderExpected) expect(t.loader, `the loader never showed\n${trace}`).toBeGreaterThan(0.9)
}

test.describe('the loader and a shown page never share the screen', () => {
  test.describe.configure({ timeout: 60_000 })
  test.use({ viewport: { width: 1440, height: 900 } })
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(instrument)
  })

  const CASES: { name: string; delays: Slow; loader?: boolean }[] = [
    { name: 'nothing late', delays: {} },
    { name: 'the animation library', delays: { gsap: 3000 } },
    { name: 'the animation library and the page', delays: { gsap: 2500, html: 1200 } },
    { name: 'the router', delays: { router: 2000, html: 800 } },
    { name: 'the page', delays: { html: 1500 }, loader: true },
    { name: 'the table data', delays: { data: 1200 } },
    { name: 'the table data, past every cap', delays: { data: 4000 } },
  ]
  for (const [from, to] of [
    ['/relays/', '/monitors/'],
    ['/monitors/', '/relays/'],
  ] as const)
    for (const c of CASES)
      test(`${from} to ${to}, clicked as soon as the table is up; late: ${c.name}`, async ({ page }) => {
        await slow(page, c.delays)
        await page.goto(`${from}?e2e&motion=full`)
        await expect(table(page, from)).toBeVisible({ timeout: 20_000 })
        await go(page, to)
        await settled(page, to)
        await check(page, c.loader)
      })

  // after a deploy: the page being left is warm, everything the next one needs is not (#1072)
  for (const to of ['/monitors/', '/relays/'] as const)
    for (const js of [1500, 3000])
      test(`a cold cache: every script of ${to} ${js} ms late`, async ({ page }) => {
        await page.goto('/about/?e2e&motion=full')
        await page.waitForFunction(() => (window as any).__nwChoreo && !(window as any).__nwChoreo.current())
        await slow(page, { js, html: 600 })
        await go(page, to)
        await settled(page, to)
        await check(page, true)
      })

  // a second click while the first page is still held behind the loader, before and after the first one's caps
  for (const wait of [900, 2300])
    test(`a second click ${wait} ms into a slow navigation`, async ({ page }) => {
      await page.goto('/about/?e2e&motion=full')
      await page.waitForFunction(() => (window as any).__nwChoreo && !(window as any).__nwChoreo.current())
      await slow(page, { js: 1200, html: 500 })
      await go(page, '/monitors/')
      await page.waitForTimeout(wait)
      await link(page, '/relays/').click()
      await settled(page, '/relays/')
      await check(page, true)
    })
})
