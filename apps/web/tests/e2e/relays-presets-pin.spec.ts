import { test, expect } from '@playwright/test'
import { useRelaySnapshot } from './helpers/snapshot'

test.beforeEach(useRelaySnapshot)

test('presets: a built-in can be taken off the bar and put back, and stays that way', async ({ page }) => {
  const bar = page.locator('.relays-host').getByRole('group', { name: 'presets' })
  const chip = bar.getByRole('button', { name: /^paid \d/ })
  const pin = page.getByRole('dialog', { name: 'presets' }).getByRole('switch', { name: 'pin paid' })
  const open = async () => {
    await page.goto('/relays/')
    await page.getByRole('button', { name: 'manage presets' }).click()
  }

  await open()
  await expect(chip).toBeVisible()
  await expect(pin).toBeChecked()
  await pin.click()
  await expect(pin).not.toBeChecked()
  await expect(chip).toHaveCount(0)

  await open()
  await expect(pin).not.toBeChecked()
  await expect(chip).toHaveCount(0)
  await pin.click()
  await expect(pin).toBeChecked()
  await expect(chip).toBeVisible()
})
