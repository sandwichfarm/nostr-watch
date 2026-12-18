import { expect, test } from '@playwright/test'

const sw = (page: import('@playwright/test').Page, name: string) =>
  page.locator(`[data-pref="sources.order"] [role="switch"][aria-label="enable ${name}"]`)

test('the status-bar source popover and the preferences page share state', async ({ page }) => {
  await page.goto('/preferences/')
  await page.locator('[data-source-popover]').click()
  const pop = page.locator('[data-source-pop]')
  await expect(pop).toBeVisible()
  await pop.locator('li[data-src="cvm"] input[type="checkbox"]').uncheck()
  await expect(sw(page, 'cvm')).toHaveAttribute('aria-checked', 'false')
  await sw(page, 'cvm').click()
  await expect(pop.locator('li[data-src="cvm"] input[type="checkbox"]')).toBeChecked()
  await page.keyboard.press('Escape')
  await expect(pop).toHaveCount(0)
})

test('the last enabled source cannot be switched off', async ({ page }) => {
  await page.goto('/preferences/')
  for (const name of ['api', 'cvm']) {
    await sw(page, name).click()
    await expect(sw(page, name)).toHaveAttribute('aria-checked', 'false')
  }
  await sw(page, 'nip-66').click()
  await expect(sw(page, 'nip-66')).toHaveAttribute('aria-checked', 'true')
})

test('a source row moves up in the order', async ({ page }) => {
  await page.goto('/preferences/')
  const rows = page.locator('[data-pref="sources.order"] .srcrow')
  await expect(rows.first()).toHaveAttribute('data-src', 'nip66')
  await page.getByRole('button', { name: 'move cvm up' }).click()
  await expect(rows.nth(1)).toHaveAttribute('data-src', 'cvm')
  expect(
    await page.evaluate(() => JSON.parse(localStorage.getItem('nw.prefs.v1') ?? '{}')['sources.order']),
  ).toEqual(['nip66', 'cvm', 'rest'])
})
