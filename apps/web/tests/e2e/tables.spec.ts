import { test, expect } from '@playwright/test'

for (const t of [
  { id: 'monitors', header: 'relays seen', preset: 'all' },
  { id: 'operators', header: 'relays', preset: 'all' },
  { id: 'software', header: 'relays', preset: 'all' },
] as const) {
  test(`${t.id} island mounts, sorts and keeps state in the URL`, async ({ page }) => {
    await page.goto(`/${t.id}/`)
    const scroll = page.getByTestId(`${t.id}-scroll`)
    await expect(scroll.locator('[role="row"]').nth(1)).toBeVisible()
    await expect(page.locator(`[data-static-table="${t.id}"]`)).toBeHidden()

    // fixed viewport: on a short window the page itself does not scroll; the island scrolls internally
    await page.setViewportSize({ width: 1280, height: 400 })
    await expect.poll(() => scroll.evaluate((el) => el.scrollHeight > el.clientHeight + 1)).toBe(true)
    const pageScrolls = await page.evaluate(
      () => document.scrollingElement!.scrollHeight > document.scrollingElement!.clientHeight + 1,
    )
    expect(pageScrolls).toBe(false)
    await page.setViewportSize({ width: 1280, height: 720 })

    const head = page.getByRole('columnheader', { name: t.header, exact: true })
    await head.getByRole('button').click()
    await expect(page).toHaveURL(/sort=/)
    await expect(head).toHaveAttribute('aria-sort', 'ascending')
    await page.getByRole('button', { name: t.preset, exact: true }).click()
    await expect(page).toHaveURL(/preset=all/)

    await page.reload()
    await expect(page.getByRole('columnheader', { name: t.header, exact: true })).toHaveAttribute(
      'aria-sort',
      'ascending',
    )
  })
}

test('monitors filter preset saves under its own namespace and survives navigation', async ({ page }) => {
  await page.goto('/monitors/')
  await expect(page.getByTestId('monitors-scroll').locator('[role="row"]').nth(1)).toBeVisible()
  await page.getByRole('button', { name: /^filter/ }).click()
  await page.getByLabel('preset name').fill('my monitors')
  await page.getByRole('button', { name: 'save as preset' }).click()
  await expect(page.getByRole('button', { name: 'my monitors' })).toBeVisible()
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('nw.presets.v1') ?? '{}'))
  expect(stored.tables.monitors.filters[0].name).toBe('my monitors')

  // client-side navigation away and back remounts the island
  await page.goto('/software/')
  await expect(page.getByTestId('software-scroll')).toBeVisible()
  await page.goto('/monitors/')
  await expect(page.getByRole('button', { name: 'my monitors' })).toBeVisible()
})

test('relays: sources live in the status bar popover, which shares state with the prefs store', async ({
  page,
}) => {
  await page.goto('/relays/')
  await expect(page.getByTestId('relays-scroll').locator('tbody tr[data-url]').first()).toBeVisible()
  // the mockup toolbar has no sources button
  await expect(page.locator('[data-toolbar-sources]')).toHaveCount(0)
  const stored = () =>
    page.evaluate(
      () =>
        JSON.parse(localStorage.getItem('nw.prefs.v1') ?? '{}')['sources.enabled'] as string[] | undefined,
    )
  const trigger = page.locator('[data-source-popover]')
  await trigger.click()
  const rest = page.locator('.statusbar-pop [data-src="rest"] input[type="checkbox"]')
  const was = await rest.isChecked()
  await rest.click()
  await expect(rest).toBeChecked({ checked: !was })
  expect((await stored())?.includes('rest') ?? true).toBe(!was)
  // closed and opened again, the popover reads the same store
  await page.keyboard.press('Escape')
  await expect(page.locator('.statusbar-pop')).toHaveCount(0)
  await trigger.click()
  await expect(rest).toBeChecked({ checked: !was })
  // and back
  await rest.click()
  await expect(rest).toBeChecked({ checked: was })
  expect((await stored())?.includes('rest') ?? true).toBe(was)
})
