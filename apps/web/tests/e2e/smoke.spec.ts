import { expect, test } from '@playwright/test'

test('home renders', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('nostr.watch · live nostr relay status')
})

test('the skip link is visually hidden until it takes keyboard focus', async ({ page }) => {
  await page.goto('/')
  const skip = page.locator('a.skip')
  const hidden = await skip.boundingBox()
  expect((hidden?.width ?? 0) * (hidden?.height ?? 0)).toBeLessThanOrEqual(1)
  await page.keyboard.press('Tab')
  await expect(skip).toBeFocused()
  const shown = await skip.boundingBox()
  expect(shown?.width ?? 0).toBeGreaterThan(40)
  expect(shown?.height ?? 0).toBeGreaterThan(10)
})
