import { expect, test } from '@playwright/test'

const nav = (page: import('@playwright/test').Page) =>
  page.evaluate(
    () =>
      new Promise<string>((done) =>
        document.addEventListener(
          'astro:page-load',
          () => done(document.documentElement.dataset.navDir ?? ''),
          { once: true },
        ),
      ),
  )

test('client navigation keeps the persistent shell and lands on the new page', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => document.querySelector('footer.statusbar')?.setAttribute('data-probe', '1'))
  const loaded = nav(page)
  await page.locator('header a[href="/relays/"]').first().click()
  await loaded
  await expect(page).toHaveURL(/\/relays\/$/)
  await expect(page.locator('footer.statusbar')).toHaveAttribute('data-probe', '1')
})

test('an interrupted navigation ends on the last page clicked', async ({ page }) => {
  await page.goto('/')
  await page.locator('header a[href="/relays/"]').first().click()
  await page.locator('header a[href="/monitors/"]').first().click()
  await expect(page).toHaveURL(/\/monitors\/$/, { timeout: 10_000 })
  await expect(page.locator('main')).toHaveCount(1)
})

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' })
  test('navigation still completes and nothing is left hidden', async ({ page }) => {
    await page.goto('/')
    await page.locator('header a[href="/software/"]').first().click()
    await expect(page).toHaveURL(/\/software\/$/)
    await expect(page.locator('main')).toHaveCount(1)
    await expect(page.locator('main h1').first()).toBeVisible()
  })
})
