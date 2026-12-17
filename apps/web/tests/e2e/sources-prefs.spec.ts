import { expect, test } from '@playwright/test'

test('the status-bar source popover and the preferences page share state', async ({ page }) => {
  await page.goto('/preferences/')
  await page.locator('[data-source-popover]').click()
  const pop = page.locator('[data-source-pop]')
  await expect(pop).toBeVisible()
  await pop.locator('li[data-src="cvm"] input[type="checkbox"]').uncheck()
  await expect(
    page.locator('[data-pref="sources.enabled"] label', { hasText: 'CVM' }).locator('input'),
  ).not.toBeChecked()
  await page.locator('[data-pref="sources.enabled"] label', { hasText: 'CVM' }).locator('input').check()
  await expect(pop.locator('li[data-src="cvm"] input[type="checkbox"]')).toBeChecked()
  await page.keyboard.press('Escape')
  await expect(pop).toHaveCount(0)
})

test('the last enabled source cannot be switched off', async ({ page }) => {
  await page.goto('/preferences/')
  const row = page.locator('[data-pref="sources.enabled"]')
  for (const name of ['API', 'CVM']) await row.locator('label', { hasText: name }).locator('input').uncheck()
  await row.locator('label', { hasText: 'NIP-66' }).locator('input').click()
  await expect(row.locator('label', { hasText: 'NIP-66' }).locator('input')).toBeChecked()
})
