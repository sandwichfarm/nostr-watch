import { expect, test } from '@playwright/test'

test('home monitors slot hosts the map napplet in a sandboxed frame and switches to the globe', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  const slot = page.locator('[data-napplet-slot="home"]')
  await expect(slot).toHaveAttribute('data-current', 'monitor-map')
  const shell = page.frameLocator('[data-napplet-slot="home"] iframe')
  await expect(shell.locator('html[data-ready="true"]')).toHaveCount(1, { timeout: 15_000 })
  await expect(shell.locator('#frame iframe')).toHaveAttribute('sandbox', 'allow-scripts')
  await slot.getByRole('tab', { name: 'globe' }).click()
  await expect(slot).toHaveAttribute('data-current', 'monitor-globe')
  await page.reload()
  await expect(page.locator('[data-napplet-slot="home"]')).toHaveAttribute('data-current', 'monitor-globe')
  expect(errors).toEqual([])
})

test('the shell refuses unknown napplets', async ({ page }) => {
  await page.goto('/napplets/shell/?napplet=../../evil')
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'refused')
  await expect(page.locator('#refused')).toContainText('unknown napplet')
})
