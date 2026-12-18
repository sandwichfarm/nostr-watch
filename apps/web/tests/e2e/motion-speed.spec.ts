import { expect, test, type Page } from '@playwright/test'

// Owner request (qol #15): one animation speed for every transition and reveal timeline. A faster setting
// shortens the measured transition and a slower one lengthens it, in real (wall-clock) time, not only in the
// timelines' own numbers; a change on the preferences page applies to the next navigation without a reload.

type Timing = { exitS: number; enterS: number; ghostMs: number; enterMs: number; reloads: number }

/** Records, per frame, when the leaving page (ghost) and the enter timeline come and go. */
function instrument() {
  const w = window as any
  w.__speed = {
    arm() {
      const st: any = (w.__speed.state = {
        exitS: 0,
        enterS: 0,
        ghostAt: 0,
        ghostGone: 0,
        enterAt: 0,
        enterEnd: 0,
      })
      const old = document.querySelector('main:not(.choreo-ghost)')
      const t0 = performance.now()
      let enter: any = null
      const tick = () => {
        const c = w.__nwChoreo
        const now = performance.now() - t0
        const ghost = document.querySelector('main.choreo-ghost')
        const ex = c?.exiting?.()
        if (ex && !st.exitS) st.exitS = ex.duration() / Math.abs(ex.timeScale() || 1)
        if (ghost && !st.ghostAt) st.ghostAt = now
        if (!ghost && st.ghostAt && !st.ghostGone) st.ghostGone = now
        const main = document.querySelector('main:not(.choreo-ghost)')
        const en = c?.current?.()
        if (main && main !== old && en && !en.paused() && !enter) {
          enter = en
          st.enterAt = now
          st.enterS = en.duration() / Math.abs(en.timeScale() || 1)
        }
        if (enter && !st.enterEnd && (c.current() !== enter || enter.progress() >= 1)) st.enterEnd = now
        if (now < 12_000 && !(st.enterEnd && st.ghostGone)) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    },
  }
}

async function settle(page: Page) {
  await page.waitForFunction(() => !!(window as any).__nwChoreo)
  await page.waitForFunction(
    () =>
      !(window as any).__nwChoreo.current() &&
      !(window as any).__nwChoreo.exiting() &&
      document.querySelectorAll('main').length === 1 &&
      !document.documentElement.classList.contains('nw-pre-enter'),
    undefined,
    { timeout: 15_000 },
  )
}

async function measure(page: Page, path: string): Promise<Timing> {
  await page.evaluate((href) => {
    document.getElementById('tx-link')?.remove()
    const a = document.createElement('a')
    a.id = 'tx-link'
    a.href = href
    a.textContent = 'go'
    a.style.cssText = 'position:fixed;top:4px;left:50%;z-index:2147483647;font-size:10px'
    document.querySelector('[data-persist]')?.append(a)
    ;(window as any).__speed.arm()
  }, path)
  await page.locator('#tx-link').click()
  await page.waitForURL((u) => u.pathname === path)
  await page.waitForFunction(
    () => {
      const s = (window as any).__speed.state
      return s.enterEnd > 0 && s.ghostGone > 0
    },
    undefined,
    { timeout: 15_000 },
  )
  await settle(page)
  const s = await page.evaluate(() => (window as any).__speed.state)
  const reloads = await page.evaluate(() => (window as any).__loads ?? 0)
  return {
    exitS: s.exitS,
    enterS: s.enterS,
    ghostMs: s.ghostGone - s.ghostAt,
    enterMs: s.enterEnd - s.enterAt,
    reloads,
  }
}

test.describe('animation speed (qol #15)', () => {
  test.describe.configure({ timeout: 90_000 })
  test.use({ viewport: { width: 1440, height: 900 } })
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(instrument)
  })

  test('faster shortens the measured transition, slower lengthens it', async ({ page }) => {
    const at: Record<string, Timing> = {}
    for (const speed of ['fastest', 'normal', 'slowest']) {
      await page.goto(`/?e2e&motion=full&speed=${speed}`)
      await settle(page)
      at[speed] = await measure(page, '/relays/')
    }
    const { fastest, normal, slowest } = at as Record<'fastest' | 'normal' | 'slowest', Timing>
    // the timelines' real length follows the multiplier (0.5×, 1×, 2×)
    expect(fastest.enterS / normal.enterS).toBeCloseTo(0.5, 1)
    expect(slowest.enterS / normal.enterS).toBeCloseTo(2, 1)
    expect(fastest.exitS / normal.exitS).toBeCloseTo(0.5, 1)
    expect(slowest.exitS / normal.exitS).toBeCloseTo(2, 1)
    // and so does what the reader sees: the old page leaves and the new one arrives faster or slower
    expect(fastest.enterMs).toBeLessThan(normal.enterMs * 0.75)
    expect(slowest.enterMs).toBeGreaterThan(normal.enterMs * 1.5)
    expect(fastest.ghostMs).toBeLessThan(normal.ghostMs)
    expect(slowest.ghostMs).toBeGreaterThan(normal.ghostMs * 1.4)
    // a slow exit is never cut short by the ghost's hard cap
    expect(slowest.ghostMs / 1000).toBeGreaterThan(slowest.exitS * 0.9)
  })

  test('a change in preferences applies to the next navigation, without a reload', async ({ page }) => {
    await page.addInitScript(() => {
      ;(window as any).__loads = ((window as any).__loads ?? 0) + 1
    })
    await page.goto('/preferences/?e2e&motion=full')
    await settle(page)
    const speedRow = page.locator('main:not(.choreo-ghost) .pref[data-pref="motion.speed"]')
    await speedRow.getByRole('button', { name: 'fastest', exact: true }).click()
    const fast = await measure(page, '/about/')
    await measure(page, '/preferences/')
    await speedRow.getByRole('button', { name: 'custom', exact: true }).click()
    const ms = speedRow.locator('input[type="number"]')
    await ms.fill('1000')
    await expect(speedRow.locator('[data-speed-factor]')).toHaveText('= 2×')
    await ms.fill('99999')
    await expect(ms).toHaveAttribute('aria-invalid', 'true')
    await expect(speedRow.locator('[data-speed-factor]')).toHaveText('= 2×') // the invalid value isn't used
    const slow = await measure(page, '/about/')
    expect(slow.enterS / fast.enterS).toBeCloseTo(4, 0)
    expect(slow.enterMs).toBeGreaterThan(fast.enterMs * 2.5)
    expect(slow.reloads).toBe(1)
    // the setting round-trips through the export file
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('nw.prefs.v1') ?? '{}'))
    expect(saved).toMatchObject({ 'motion.speed': 'custom', 'motion.speedMs': 1000 })
  })

  test('reduced motion and "none" win over the speed', async ({ page }) => {
    await page.goto('/?e2e&motion=reduced&speed=slowest')
    await settle(page)
    const t0 = Date.now()
    await page.locator('header a[href="/relays/"]').first().click()
    await page.waitForURL('**/relays/')
    await settle(page)
    expect(await page.evaluate(() => (window as any).__nwChoreo.current())).toBeNull()
    expect(Date.now() - t0).toBeLessThan(5000)
    await page.goto('/?e2e&motion=full&speed=slowest&vt=none')
    await settle(page)
    await page.locator('header a[href="/relays/"]').first().click()
    await page.waitForURL('**/relays/')
    expect(await page.locator('main.choreo-ghost').count()).toBe(0)
  })
})
