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
  const nav = page.getByRole('navigation', { name: 'primary' })
  await nav.evaluate((el) => el.setAttribute('data-test-kept', 'yes'))
  await nav.getByRole('link', { name: /relays/ }).click()
  await page.waitForURL('**/relays/')
  await expect(page.locator('.viewhost tr[data-url]').first()).toBeVisible()
  await expect(nav).toHaveAttribute('data-test-kept', 'yes')
})
