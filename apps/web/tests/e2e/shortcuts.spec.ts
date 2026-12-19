import { expect, test } from '@playwright/test'

// Preferences › accessibility (mockups shell.js › shortcuts, prefs.js › announce): the single keys work, the pref
// turns them off, ⌘K keeps working, and /relays/ has its live region.

// the shortcuts load at idle with the status bar: retry the first key until they are wired
async function press(page: import('@playwright/test').Page, key: string, done: () => Promise<void>) {
  await expect(async () => {
    await page.locator('body').press(key)
    await done()
  }).toPass({ timeout: 10_000 })
}

test('/ focuses the search, , opens the preferences drawer, t flips the theme', async ({ page }) => {
  await page.goto('/about/?scheme=dark&motion=off')
  const search = page.locator('.shell-header .search input')
  await press(page, '/', () => expect(search).toBeFocused({ timeout: 500 }))
  await search.blur()
  await page.locator('body').press(',')
  const drawer = page.getByRole('dialog', { name: 'preferences' })
  await expect(drawer).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(drawer).toHaveCount(0)
  await page.locator('body').press('t')
  await expect(page.locator('html')).toHaveAttribute('data-scheme', 'light')
  await page.locator('body').press('t')
  await expect(page.locator('html')).toHaveAttribute('data-scheme', 'dark')
})

test('g then r goes to /relays/', async ({ page }) => {
  await page.goto('/about/?motion=off')
  await press(page, 'g', async () => {
    await page.locator('body').press('r')
    await expect(page).toHaveURL(/\/relays\/$/, { timeout: 1000 })
  })
})

test('a key typed into a field is text, not a shortcut', async ({ page }) => {
  await page.goto('/about/?scheme=dark&motion=off')
  const search = page.locator('.shell-header .search input')
  await press(page, '/', () => expect(search).toBeFocused({ timeout: 500 }))
  await page.keyboard.type('t,g')
  await expect(search).toHaveValue('t,g')
  await expect(page.locator('html')).toHaveAttribute('data-scheme', 'dark')
  await expect(page.getByRole('dialog', { name: 'preferences' })).toHaveCount(0)
})

test('with single-key shortcuts off the keys do nothing, and ⌘K still works', async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem('nw.prefs.v1', JSON.stringify({ 'a11y.shortcuts': false })),
  )
  await page.goto('/about/?scheme=dark&motion=off')
  const search = page.locator('.shell-header .search input')
  // ⌘K works as soon as the status bar is installed; the shortcuts module follows at the next idle (the wait)
  await press(page, 'ControlOrMeta+k', () => expect(search).toBeFocused({ timeout: 500 }))
  await search.blur()
  await page.waitForTimeout(1500)
  await page.locator('body').press('t')
  await page.locator('body').press(',')
  await page.locator('body').press('g')
  await page.locator('body').press('r')
  await page.waitForTimeout(500)
  await expect(page.locator('html')).toHaveAttribute('data-scheme', 'dark')
  await expect(page.getByRole('dialog', { name: 'preferences' })).toHaveCount(0)
  await expect(page).toHaveURL(/\/about\//)
})

test('the preferences row switches them off live', async ({ page }) => {
  await page.goto('/preferences/?scheme=dark&motion=off')
  const sw = page.locator('[data-pref="a11y.shortcuts"] [role="switch"]')
  await expect(sw).toHaveAttribute('aria-checked', 'true')
  await sw.click()
  await expect(sw).toHaveAttribute('aria-checked', 'false')
  await page.locator('body').click({ position: { x: 5, y: 5 } })
  await page.waitForTimeout(1500)
  await page.locator('body').press('t')
  await page.waitForTimeout(300)
  await expect(page.locator('html')).toHaveAttribute('data-scheme', 'dark')
})

test('/relays/ has one polite, visually hidden live region', async ({ page }) => {
  await page.goto('/relays/')
  await expect(page.locator('[data-testid="relays-scroll"] tbody tr[data-url]').first()).toBeVisible()
  const region = page.locator('#nw-live-announcer')
  await expect(region).toHaveCount(1)
  await expect(region).toHaveAttribute('aria-live', 'polite')
  await expect(region).toHaveClass(/\bsr-only\b/)
})
