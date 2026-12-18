import { expect, test, type Page } from '@playwright/test'

// Owner request (qol #15): one animation speed for every transition and reveal timeline. A faster setting
// shortens the measured transition and a slower one lengthens it, in real (wall-clock) time, not only in the
// timelines' own numbers; a change on the preferences page applies to the next navigation without a reload.

type Timing = {
  exitS: number
  enterS: number
  /** the timelines' own time scales (the speed setting, independent of how many blocks the page had) */
  exitRate: number
  enterRate: number
  ghostMs: number
  /** how much of the exit timeline was still unplayed when the ghost was removed (0: it played to its end) */
  exitLeft: number
  enterMs: number
  reloads: number
}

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
      let exit: any = null
      const tick = () => {
        const c = w.__nwChoreo
        const now = performance.now() - t0
        const ghost = document.querySelector('main.choreo-ghost')
        const ex = c?.exiting?.()
        if (ex && !st.exitS) {
          st.exitS = ex.duration() / Math.abs(ex.timeScale() || 1)
          st.exitRate = Math.abs(ex.timeScale())
          exit = ex
        }
        if (ghost && !st.ghostAt) st.ghostAt = now
        if (!ghost && st.ghostAt && !st.ghostGone) {
          st.ghostGone = now
          // a mirrored exit plays in reverse, down to 0
          st.exitLeft = exit.data === 'mirror' ? exit.time() : exit.duration() - exit.time()
        }
        const main = document.querySelector('main:not(.choreo-ghost)')
        const en = c?.current?.()
        if (main && main !== old && en && !en.paused() && !enter) {
          enter = en
          st.enterAt = now
          st.enterS = en.duration() / Math.abs(en.timeScale() || 1)
          st.enterRate = Math.abs(en.timeScale())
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
    exitRate: s.exitRate,
    enterRate: s.enterRate,
    ghostMs: s.ghostGone - s.ghostAt,
    exitLeft: s.exitLeft,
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
      // a static page (no island): the same blocks every run, so only the speed changes the timelines
      at[speed] = await measure(page, '/about/')
    }
    const { fastest, normal, slowest } = at as Record<'fastest' | 'normal' | 'slowest', Timing>
    // the timelines' time scale is exactly the multiplier's inverse (0.5×, 1×, 2×)
    expect(fastest.enterRate / normal.enterRate).toBeCloseTo(2, 3)
    expect(slowest.enterRate / normal.enterRate).toBeCloseTo(0.5, 3)
    expect(fastest.exitRate / normal.exitRate).toBeCloseTo(2, 3)
    expect(slowest.exitRate / normal.exitRate).toBeCloseTo(0.5, 3)
    // their real length follows (the page is the same; only the speed differs)
    expect(fastest.enterS / normal.enterS).toBeGreaterThan(0.4)
    expect(fastest.enterS / normal.enterS).toBeLessThan(0.6)
    expect(slowest.enterS / normal.enterS).toBeGreaterThan(1.7)
    expect(slowest.enterS / normal.enterS).toBeLessThan(2.3)
    // and so does what the reader sees (loose: wall-clock time on a slow runner is noisy)
    expect(fastest.enterMs).toBeLessThan(normal.enterMs)
    expect(slowest.enterMs).toBeGreaterThan(normal.enterMs * 1.3)
    expect(slowest.ghostMs).toBeGreaterThan(normal.ghostMs)
    // a slow exit is never cut short by the ghost's hard cap (read off the timeline: the ghost's time on screen is
    // sampled per frame, so one long frame on a slow runner makes a complete exit look short)
    expect(slowest.exitLeft).toBeCloseTo(0, 3)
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
    expect(fast.enterRate / slow.enterRate).toBeCloseTo(4, 3)
    expect(slow.enterMs).toBeGreaterThan(fast.enterMs * 2)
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
