import { expect, test } from '@playwright/test'

// Static-first: with JavaScript disabled every key page still renders its content from the built HTML.
test.use({ javaScriptEnabled: false })

test('key pages render without JavaScript', async ({ page }) => {
  for (const p of [
    '/',
    '/relays/',
    '/relays/wss/2-25-5-92.sslip.io/',
    '/monitors/',
    '/software/',
    '/about/',
  ]) {
    await page.goto(p)
    await expect(page.locator('main'), p).toBeVisible()
    await expect(page.locator('h1'), p).toHaveCount(1)
  }
  await page.goto('/relays/')
  expect(await page.locator('main table tbody tr').count()).toBeGreaterThan(0)
  await page.goto('/monitors/')
  await expect(page.locator('[data-static-table="monitors"] tbody tr').first()).toBeVisible()
})

test('both of the home page’s tabs show their content without JavaScript', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('#changes a.change').first()).toBeVisible()
  await expect(page.locator('#movers')).toBeVisible()
})
