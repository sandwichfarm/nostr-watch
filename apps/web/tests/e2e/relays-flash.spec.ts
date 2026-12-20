import { expect, test, type Page } from '@playwright/test'
import { startMockRelay, type MockRelay } from './helpers/mock-relay'

// The update flash on /relays/ is visible: not only the class, but the painted background of the cells (sticky
// first cell included) and of the cards. Needs the test build (?nw-test-relay points the live layer at a mock).
let relay: MockRelay
test.beforeEach(async () => {
  relay = await startMockRelay()
})
test.afterEach(async () => {
  await relay.close()
})

const now = () => Math.floor(Date.now() / 1000)
const open = async (page: Page, query: string) => {
  // the page reads only the monitors the visitor chose: choose the mock's (so the rows need the `all` preset)
  const { pubkey } = relay.push30166('wss://unlisted.example', { open: 1, read: 1, write: 1 }, now())
  await page.addInitScript(
    (pk) => localStorage.setItem('nw.prefs.v1', JSON.stringify({ 'monitors.selected': [pk] })),
    pubkey,
  )
  await page.goto(`/relays/?e2e&preset=all&${query}&nw-test-relay=${encodeURIComponent(relay.url)}`)
  await expect(page.locator('.viewhost [data-key]').first()).toBeVisible()
  await relay.subscribed(30166)
}

type Seen = { alpha: number; ms: number; box: string[]; text: boolean; others: number }
/** sample every frame: the strongest violet painted by `paints` (all of them at once), and how long it lasted */
const watch = (page: Page, key: string, paints: string[]) =>
  page.evaluate(
    ([k, sels]) => {
      const w = window as unknown as { seen: Seen }
      const s: Seen = (w.seen = { alpha: 0, ms: 0, box: [], text: false, others: 0 })
      const alphaOf = (el: Element) => {
        const m = /238, 130, 238(?:, ([\d.]+))?\)/.exec(getComputedStyle(el).backgroundImage)
        return m ? Number(m[1] ?? 1) : 0
      }
      let from = 0
      const loop = () => {
        const row = document.querySelector(`.viewhost [data-key="${k as string}"]`)
        if (row) {
          const els = (sels as string[]).map((q) => (q === ':self' ? row : row.querySelector(q)!))
          const a = Math.min(...els.map(alphaOf))
          if (a > 0) {
            from ||= performance.now()
            s.ms = performance.now() - from
          }
          s.alpha = Math.max(s.alpha, a)
          const r = row.getBoundingClientRect()
          const box = `${r.width}x${r.height}`
          if (!s.box.includes(box)) s.box.push(box)
          const o = row.querySelector('[data-col="open"]')
          if (o?.classList.contains('changed')) s.text = true
        }
        s.others = Math.max(
          s.others,
          document.querySelectorAll(`.viewhost .animate-flash:not([data-key="${k as string}"])`).length,
        )
        requestAnimationFrame(loop)
      }
      loop()
    },
    [key, paints] as const,
  )
const seen = (page: Page) => page.evaluate(() => (window as unknown as { seen: Seen }).seen)

for (const view of ['table', 'cards'] as const) {
  for (const motion of ['full', 'reduced', 'off'] as const) {
    test(`a live report flashes the ${view} view (motion ${motion})`, async ({ page }, info) => {
      await open(page, `motion=${motion}&view=${view}`)
      if (motion === 'full') {
        // The entrance can still be translating and hiding rows after the relay subscribes.
        // Measure the live flash on the settled view and capture its visible peak.
        await page.waitForFunction(() => {
          const w = window as unknown as { __nwChoreo?: { current(): unknown } }
          return w.__nwChoreo?.current() === null
        })
      }
      const el = page.locator('.viewhost [data-key]').nth(3)
      const url = (await el.getAttribute('data-url'))!
      const key = (await el.getAttribute('data-key'))!
      const row = page.locator(`.viewhost [data-key="${key}"]`)
      const value = row.locator('[data-col="open"]')
      // the first report proves the live layer is connected; no row may flash before it
      await expect(page.locator('.viewhost .animate-flash')).toHaveCount(0)
      relay.push30166(url, { open: 111, read: 40, write: 50 }, now())
      await expect(value).toHaveText(/^111\b/)
      await expect(row).not.toHaveClass(/animate-flash/, { timeout: 3000 })

      await watch(page, key, view === 'table' ? ['td.chk', 'td.host', 'td[data-col="open"]'] : [':self'])
      relay.push30166(url, { open: 222, read: 40, write: 50 }, now() + 1)
      await expect(value).toHaveText(/^222\b/)
      if (motion === 'off') {
        await page.waitForTimeout(300)
        expect((await seen(page)).alpha).toBe(0)
        return
      }
      await expect(row).toHaveClass(/animate-flash/)
      if (view === 'table') await expect(row.locator('[data-col="read"]')).not.toHaveClass(/changed/)
      if (motion === 'full') {
        // hold the animation at its peak for the picture, then let it run on
        await row.evaluate((r) =>
          r.getAnimations({ subtree: true }).forEach((a) => (a.pause(), (a.currentTime = 50))),
        )
        expect(await row.evaluate((r) => r.checkVisibility({ opacityProperty: true }))).toBe(true)
        await page.screenshot({ path: info.outputPath(`flash-${view}.png`) })
        await row.evaluate((r) => r.getAnimations({ subtree: true }).forEach((a) => a.play()))
      }
      await expect(row).not.toHaveClass(/animate-flash/, { timeout: 3000 })
      const s = await seen(page)
      expect(s.alpha).toBeGreaterThan(0.04)
      expect(s.ms).toBeGreaterThan(700)
      expect(s.text).toBe(true)
      expect(s.others).toBe(0)
      expect(s.box).toHaveLength(1) // no layout shift
    })
  }
}

test('a report from beyond the virtual window flashes once when it rises to the top', async ({ page }) => {
  const target = 'wss://last.example/'
  const data = Array.from({ length: 120 }, (_, i) => ({
    url: i === 119 ? target : `wss://r${i}.example/`,
    state: 'online',
    lastSeen: now() - i - 300,
    rtt: { open: 500 },
  }))
  await page.route('**/relays/data.json', (r) => r.fulfill({ json: { data } }))
  await open(page, 'motion=reduced')
  const row = page.locator(`tr[data-url="${target}"]`)
  await expect(row).toHaveCount(0)
  await page.mouse.move(5, 5)
  relay.push30166(target, { open: 95, read: 33, write: 44 }, now() + 1)
  await expect(row).toHaveClass(/animate-flash/, { timeout: 9000 })
  await expect(row.locator('[data-col="open"]')).toHaveClass(/changed/)
  await expect(row.locator('[data-col="last"]')).toHaveClass(/changed/)
  await expect(row).toHaveAttribute('aria-rowindex', '2')
  await expect(row).not.toHaveClass(/animate-flash/)
})

test('sorting, filtering and scrolling never flash', async ({ page }) => {
  await open(page, 'motion=full')
  await page.evaluate(() => {
    const w = window as unknown as { flashed: number }
    w.flashed = 0
    new MutationObserver((ms) => {
      for (const m of ms) if ((m.target as Element).classList.contains('animate-flash')) w.flashed++
    }).observe(document.body, { subtree: true, attributeFilter: ['class'] })
  })
  await page.getByRole('columnheader', { name: /^open/ }).click()
  await expect(page.locator('th[aria-sort]')).toContainText('open')
  await page.getByLabel('search relays').fill('relay')
  await page.getByLabel('search relays').fill('')
  await page.getByTestId('relays-scroll').evaluate((el) => el.scrollTo(0, 2000))
  await expect
    .poll(() =>
      page
        .locator('tbody tr.vspacer')
        .first()
        .evaluate((e) => e.clientHeight),
    )
    .toBeGreaterThan(500)
  expect(await page.evaluate(() => (window as unknown as { flashed: number }).flashed)).toBe(0)
})
