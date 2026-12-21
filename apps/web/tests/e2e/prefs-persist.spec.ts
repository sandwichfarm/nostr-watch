import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

test('a chosen skin persists and is applied before first paint', async ({ page }) => {
  await page.goto('/preferences/')
  await page.locator('[data-pref="appearance.skin"] .skin-pick button', { hasText: 'paper' }).click()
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

test('a chosen skin keeps its stylesheet across a soft navigation', async ({ page }) => {
  await page.goto('/preferences/')
  await page.locator('[data-pref="appearance.skin"] .skin-pick button', { hasText: 'paper' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-skin', 'paper')
  // a hard load: the head script links the chosen skin's sheet, and no page's markup has it
  await page.goto('/about/')
  const sheet = page.locator('head link[data-skin-css="paper"]')
  await expect(sheet).toHaveCount(1)
  await page
    .getByRole('navigation', { name: 'primary' })
    .getByRole('link', { name: /relays/ })
    .click()
  await page.waitForURL('**/relays/')
  await expect(page.locator('main:not(.choreo-ghost) h1')).toBeVisible()
  // the router pins the leaving page's sheets during its exit: the bug showed once that ghost was dropped
  await expect(page.locator('.choreo-ghost')).toHaveCount(0)
  await page.waitForTimeout(500)
  await expect(page.locator('html')).toHaveAttribute('data-skin', 'paper')
  await expect(sheet).toHaveCount(1)
})

test('preferences export and reset work', async ({ page }) => {
  await page.goto('/preferences/')
  const density = page.locator('[data-pref="appearance.density"]')
  await density.getByRole('button', { name: 'compact', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-density', 'compact')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'export' }).click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/^nostr-watch-preferences-\d{4}-\d{2}-\d{2}\.json$/)
  const exported = JSON.parse(await readFile((await file.path())!, 'utf8'))
  expect(exported.prefs['appearance.density']).toBe('compact')
  // the row's reset shows once the value differs from its default, and puts the default back
  await density.getByRole('button', { name: 'reset' }).click()
  await expect(page.locator('html')).not.toHaveAttribute('data-density', /./)
  await expect(density.getByRole('button', { name: 'auto', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(density.getByRole('button', { name: 'reset' })).toBeHidden()
  expect(await page.evaluate(() => localStorage.getItem('nw.prefs.v1'))).toBeNull()
})

test('preferences import applies a file and says what it did', async ({ page }) => {
  await page.goto('/preferences/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'import' }).click()
  await (
    await chooser
  ).setFiles({
    name: 'p.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({ kind: 'nostr.watch/preferences', version: 1, prefs: { 'appearance.skin': 'tui' } }),
    ),
  })
  await expect(page.locator('[data-prefs-note]')).toHaveText('applied 1')
  await expect(page.locator('html')).toHaveAttribute('data-skin', 'tui')
})

test('the settings search filters rows and the rail links to each group', async ({ page }) => {
  await page.goto('/preferences/')
  await page.getByRole('searchbox', { name: 'search settings' }).fill('failover')
  await expect(page.locator('.pref:visible')).toHaveCount(1)
  await expect(page.locator('.pref:visible')).toHaveAttribute('data-pref', 'sources.failover')
  await page.getByRole('searchbox', { name: 'search settings' }).fill('')
  await page.locator('[data-prefs-rail] a', { hasText: 'storage' }).click()
  await expect(page).toHaveURL(/#group-storage$/)
  await expect(page.locator('#group-storage')).toBeInViewport()
})

test('the skin picker lays out each skin as a readable button', async ({ page }) => {
  await page.goto('/preferences/')
  const buttons = page.locator('[data-pref="appearance.skin"] .skin-pick button')
  await expect(buttons.first()).toBeVisible()
  const widths = await buttons.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width))
  expect(widths.length).toBeGreaterThan(1)
  expect(Math.min(...widths)).toBeGreaterThan(16)
})
