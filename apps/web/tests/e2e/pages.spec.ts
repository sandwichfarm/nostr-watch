import { expect, test } from '@playwright/test'

test('no CSP violations or page errors on key pages', async ({ page }) => {
  const problems: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error' && /Content Security Policy|CSP/i.test(m.text())) problems.push(m.text())
  })
  page.on('pageerror', (e) => problems.push(String(e)))
  for (const p of ['/', '/relays/', '/monitors/', '/software/', '/sources/', '/about/', '/preferences/']) {
    await page.goto(p)
    await expect(page.locator('main')).toBeVisible()
  }
  expect(problems).toEqual([])
})

test('client navigation keeps the shell and lands on the target', async ({ page }) => {
  await page.goto('/')
  await page
    .getByRole('navigation', { name: 'primary' })
    .getByRole('link', { name: /relays/ })
    .click()
  await page.waitForURL('**/relays/')
  await expect(page.locator('tr[data-relay]').first()).toBeVisible()
})
