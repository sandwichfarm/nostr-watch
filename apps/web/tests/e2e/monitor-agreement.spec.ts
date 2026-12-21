import { expect, test } from '@playwright/test'

// The monitor page's agreement: the tile's details button opens the panel, the panel's settings change the score, and
// both the open panel and the settings are kept between visits (prefs, localStorage).
const JOHANNESBURG = '/monitors/npub1nwza2nxyhjyx6crc97qdvahyr0rr0mf7e3ea9w664wkufxwk5dqqt8x00m/'

test('agreement details open, change the score and are kept after a reload', async ({ page }) => {
  await page.goto(`${JOHANNESBURG}?motion=off`)
  const score = page.locator('.tile [data-agreement-score]')
  const panel = page.locator('#agreement')
  const toggle = page.locator('[data-agree-toggle]')
  await expect(panel).toBeHidden()
  const before = await score.textContent()

  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(panel).toBeVisible()
  await expect(panel.locator('.agree-row').first()).toBeVisible()

  await panel.getByRole('button', { name: 'weakest fact' }).click()
  await expect(score).not.toHaveText(before ?? '')
  const weakest = await score.textContent()

  await page.reload()
  await expect(panel).toBeVisible()
  await expect(panel.getByRole('button', { name: 'weakest fact' })).toHaveAttribute('aria-pressed', 'true')
  await expect(score).toHaveText(weakest ?? '')

  await toggle.click()
  await expect(panel).toBeHidden()
})
