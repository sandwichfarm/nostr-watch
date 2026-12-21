import { expect, test, type Page } from '@playwright/test'

// Owner request (qol #16): a loading graphic between pages. It shows only when the next page is late (after the
// delay), fades out into the enter and never survives it; a fast navigation shows none and fetches none of its
// code; switched off, nothing is fetched either; every style renders, with no CSP error.
//
// A navigation is made late by holding the next page's HTML until the test releases it.

const LOADER = '[data-nw-loader]'

type Seen = {
  attached: number
  maxOpacity: number
  /** the loader's opacity on the last frame it was on screen */
  lastOpacity: number
  removedAt: number
  enterAt: number
  enterEnd: number
  styles: string[]
}

/** Per frame: is the loader on screen, how opaque, and where the enter is. */
function instrument() {
  const w = window as any
  w.__ld = { attached: 0, maxOpacity: 0, lastOpacity: -1, removedAt: 0, enterAt: 0, enterEnd: 0, styles: [] }
  const st = w.__ld
  new MutationObserver((list) => {
    for (const m of list)
      for (const n of Array.from(m.addedNodes))
        if (n instanceof HTMLElement && n.matches('[data-nw-loader]') && !n.dataset.seen) {
          n.dataset.seen = '1'
          st.attached++
          st.styles.push(n.dataset.style)
        }
  }).observe(document, { childList: true, subtree: true }) // init scripts run before <html> exists
  const t0 = performance.now()
  let prev: number | null = null
  let enter: any = null
  const tick = () => {
    const now = performance.now() - t0
    const host = document.querySelector('[data-nw-loader]')
    const op = host ? Number(getComputedStyle(host).opacity) : null
    if (op != null) st.maxOpacity = Math.max(st.maxOpacity, op)
    if (op == null && prev != null) {
      st.lastOpacity = prev
      st.removedAt = now
    }
    prev = op
    const en = w.__nwChoreo?.current?.()
    if (en && !en.paused() && en !== enter) {
      enter = en
      st.enterAt = now
      st.enterEnd = 0
    }
    if (enter && !st.enterEnd && (w.__nwChoreo.current() !== enter || enter.progress() >= 1))
      st.enterEnd = now
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

async function prefsWith(page: Page, p: Record<string, unknown>) {
  await page.addInitScript((v) => {
    try {
      localStorage.setItem('nw.prefs.v1', JSON.stringify(v))
    } catch {
      /* a sandboxed napplet frame */
    }
  }, p)
}

async function ready(page: Page) {
  await page.waitForFunction(() => !!(window as any).__nwChoreo)
  await page.waitForFunction(
    () =>
      !(window as any).__nwChoreo.current() &&
      !(window as any).__nwChoreo.exiting() &&
      !document.documentElement.classList.contains('nw-pre-enter'),
    undefined,
    { timeout: 15_000 },
  )
}

/** Navigate to `path` with its HTML held until `release()`. */
async function slowNav(page: Page, path: string) {
  let release!: () => void
  const held = new Promise<void>((r) => (release = r))
  await page.route(`**${path}`, async (route) => {
    if (route.request().resourceType() !== 'fetch') return route.continue()
    await held
    await route.continue()
  })
  await click(page, path)
  return release
}

async function click(page: Page, path: string) {
  await page.evaluate((href) => {
    document.getElementById('ld-link')?.remove()
    const a = document.createElement('a')
    a.id = 'ld-link'
    a.href = href
    a.textContent = 'go'
    a.style.cssText = 'position:fixed;top:4px;left:50%;z-index:2147483647;font-size:10px'
    document.querySelector('[data-persist]')?.append(a)
  }, path)
  await page.locator('#ld-link').click()
}

const seen = (page: Page) => page.evaluate(() => (window as any).__ld as Seen)

test.describe('loading graphic between pages (qol #16)', () => {
  test.describe.configure({ timeout: 60_000 })
  test.use({ viewport: { width: 1440, height: 900 } })
  let chunks: string[]
  let cspErrors: string[]
  test.beforeEach(async ({ page }) => {
    chunks = []
    cspErrors = []
    page.on('request', (r) => {
      if (/\/_astro\/loader-/.test(r.url())) chunks.push(r.url().split('/').pop()!)
    })
    page.on('console', (m) => {
      if (m.type() === 'error' && /Content Security Policy|Refused to/i.test(m.text()))
        cspErrors.push(m.text())
    })
    await page.addInitScript(instrument)
  })

  test('a late page shows it after the delay, then it fades into the enter and is gone', async ({ page }) => {
    await prefsWith(page, { 'motion.loaderStyle': 'hairlines', 'motion.loaderDelay': 200 })
    await page.goto('/?e2e&motion=full')
    await ready(page)
    const t0 = Date.now()
    const release = await slowNav(page, '/about/')
    await expect(page.locator(LOADER)).toHaveCount(1, { timeout: 5000 })
    expect(Date.now() - t0).toBeGreaterThanOrEqual(200) // never before its delay
    await expect.poll(() => page.locator(LOADER).evaluate((e) => Number(getComputedStyle(e).opacity))).toBe(1)
    await expect(page.locator(LOADER)).toHaveAttribute('data-style', 'hairlines')
    expect(await page.locator(`${LOADER} canvas`).count()).toBe(1)
    release()
    await page.waitForURL('**/about/')
    await ready(page)
    await expect(page.locator(LOADER)).toHaveCount(0)
    await expect.poll(async () => (await seen(page)).enterEnd).toBeGreaterThan(0)
    const s = await seen(page)
    expect(s.attached).toBe(1)
    // it faded out (no pop): almost transparent on its last frame, and gone by the end of the enter
    expect(s.lastOpacity).toBeLessThan(0.35)
    expect(s.removedAt).toBeGreaterThan(0)
    expect(s.enterEnd).toBeGreaterThan(0)
    expect(s.removedAt).toBeLessThanOrEqual(s.enterEnd)
    // the new page arrived as a chained enter, as without the loader
    expect(await page.locator('main').count()).toBe(1)
    expect(await page.locator('.choreo-ghost').count()).toBe(0)
    expect(chunks.some((c) => c.startsWith('loader-gl.'))).toBe(true)
    expect(cspErrors).toEqual([])
  })

  test('relays to monitors keeps the loader up while the table data and scene are still downloading', async ({
    page,
  }) => {
    await prefsWith(page, {
      'motion.loaderStyle': 'hairlines',
      'motion.loaderDelay': 100,
      'table.live': false,
    })
    await page.goto('/relays/?e2e&motion=full')
    await expect(page.locator('[data-testid="relays-scroll"] tbody tr[data-key]').first()).toBeVisible()
    await ready(page)
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    for (const pattern of ['**/monitors/data.json', '**/_astro/loader-hairlines.*.js'])
      await page.route(pattern, async (route) => {
        await held
        await route.continue()
      })
    await page.locator('.shell-header .nav a[href="/monitors/"]').click()
    await page.waitForURL('**/monitors/')
    const host = page.locator(LOADER)
    await expect(host).toHaveCSS('opacity', '1')
    expect(await host.evaluate((el) => getComputedStyle(el, '::before').width)).toBe('10px')
    await expect(page.locator('[data-static-table="monitors"]').first()).toBeAttached()
    release()
    await expect(page.locator('[data-static-table="monitors"]')).toHaveCount(0)
    await expect(page.locator('[data-table-island-host="monitors"] .dt')).toBeVisible()
    await expect(host).toHaveCount(0)
    await ready(page)
    expect((await seen(page)).attached).toBe(1)
  })

  test('a fast page shows none and fetches none of its code', async ({ page }) => {
    await page.goto('/?e2e&motion=full')
    await ready(page)
    for (const path of ['/about/', '/sources/', '/']) {
      await click(page, path)
      await page.waitForURL((u) => u.pathname === path)
      await ready(page)
    }
    expect((await seen(page)).attached).toBe(0)
    expect(chunks).toEqual([])
  })

  test('switched off: a late page shows none and nothing is fetched', async ({ page }) => {
    await prefsWith(page, { 'motion.loader': false })
    await page.goto('/?e2e&motion=full')
    await ready(page)
    const release = await slowNav(page, '/about/')
    await page.waitForTimeout(900)
    release()
    await page.waitForURL('**/about/')
    await ready(page)
    expect((await seen(page)).attached).toBe(0)
    expect(chunks).toEqual([])
  })

  for (const style of ['hairlines', 'fluid', 'minimal'] as const)
    for (const scheme of ['dark', 'light'] as const)
      test(`${style} renders (${scheme}), with no CSP error`, async ({ page }) => {
        await prefsWith(page, { 'motion.loaderStyle': style, 'motion.loaderDelay': 0 })
        await page.goto(`/?e2e&motion=full&scheme=${scheme}`)
        await ready(page)
        const release = await slowNav(page, '/sources/')
        const host = page.locator(LOADER)
        await expect(host).toHaveCount(1, { timeout: 5000 })
        await expect(host).toHaveAttribute('data-style', style) // not the no-WebGL fallback
        // the scene paints: a WebGL frame read back in the same task, or the mark on screen
        const painted = await host.evaluate((e: any) => e.__probe())
        expect(painted).toBeGreaterThan(style === 'hairlines' ? 0.005 : 0.5)
        release()
        await page.waitForURL('**/sources/')
        await ready(page)
        await expect(host).toHaveCount(0)
        expect(chunks.some((c) => c.startsWith(`loader-${style}.`))).toBe(true)
        expect(chunks.some((c) => c.startsWith('loader-gl.'))).toBe(style !== 'minimal') // minimal needs no three.js
        expect(cspErrors).toEqual([])
      })

  test('reduced motion: a still frame, still removed after the swap; an interrupted one is dropped', async ({
    page,
  }) => {
    await prefsWith(page, { 'motion.loaderStyle': 'minimal', 'motion.loaderDelay': 0 })
    await page.goto('/?e2e&motion=reduced')
    await ready(page)
    const release = await slowNav(page, '/about/')
    const host = page.locator(LOADER)
    await expect(host).toHaveCount(1, { timeout: 5000 })
    expect(
      await host.evaluate(
        (e) =>
          e.getAnimations({ subtree: true }).filter((a) => a.effect?.getTiming().iterations === Infinity)
            .length,
      ),
    ).toBe(0)
    release()
    await page.waitForURL('**/about/')
    await expect(host).toHaveCount(0, { timeout: 3000 })

    // a second late navigation interrupted by a third: the second's loader never survives
    const r2 = await slowNav(page, '/sources/')
    await expect(host).toHaveCount(1, { timeout: 5000 })
    await page.unroute('**/sources/')
    r2()
    await click(page, '/')
    await page.waitForURL((u) => u.pathname === '/')
    await expect(host).toHaveCount(0, { timeout: 3000 })
  })
})
