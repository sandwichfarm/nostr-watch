import { expect, test } from '@playwright/test'

test('a chosen skin persists and is applied before first paint', async ({ page }) => {
  await page.goto('/preferences/')
  await page.locator('[data-pref="appearance.skin"] .swatch', { hasText: 'paper' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-skin', 'paper')
  // On reload the head script must set the skin before any body content is parsed.
  await page.addInitScript(() => {
    document.addEventListener('readystatechange', () => {
      if (document.readyState === 'interactive')
        (window as unknown as { __skinAtParse?: string }).__skinAtParse =
          document.documentElement.dataset.skin
    })
  })
  await page.reload()
  expect(await page.evaluate(() => (window as unknown as { __skinAtParse?: string }).__skinAtParse)).toBe(
    'paper',
  )
  await expect(page.locator('html')).toHaveAttribute('data-skin', 'paper')
})

test('preferences export and reset work', async ({ page }) => {
  await page.goto('/preferences/')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'export' }).click()
  expect((await download).suggestedFilename()).toMatch(/^nostr-watch-preferences-\d{4}-\d{2}-\d{2}\.json$/)
  await page.getByRole('button', { name: 'reset all' }).click()
  await expect(page.getByRole('status')).toHaveText('reset to defaults')
})

test('the skin picker lays out each skin as a readable button', async ({ page }) => {
  await page.goto('/preferences/')
  const buttons = page.locator('[data-pref="appearance.skin"] .swatch')
  await expect(buttons.first()).toBeVisible()
  const widths = await buttons.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width))
  expect(widths.length).toBeGreaterThan(1)
  expect(Math.min(...widths)).toBeGreaterThan(16)
})
