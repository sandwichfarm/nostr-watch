import { test, expect } from '@playwright/test'
import { useRelaySnapshot } from './helpers/snapshot'

test.beforeEach(useRelaySnapshot)

test.describe('relays island', () => {
  test('filters, sorts, keeps state in the URL and saves a preset', async ({ page }) => {
    await page.goto('/relays/')
    const scroll = page.getByTestId('relays-scroll')
    await expect(scroll.locator('tbody tr[data-url]').first()).toBeVisible()
    await expect(page.locator('[data-static-relays]')).toBeHidden()

    // the count lives in the status bar (mockups shell.js › setStatusCount)
    const count = page.locator('[data-shown-n]')
    const all = await count.textContent()
    await page.getByRole('button', { name: /^fast/ }).click()
    await expect(page).toHaveURL(/preset=fast/)
    await expect(count).not.toHaveText(all ?? '')

    // the default sort (last seen, newest first) is not in the URL; a first click sorts ascending, a second reverses
    expect(page.url()).not.toContain('sort=')
    await page.getByRole('columnheader', { name: /open ms/ }).click()
    await page.getByRole('columnheader', { name: /open ms/ }).click()
    await expect(page).toHaveURL(/sort=open%3Adesc|sort=open:desc/)

    // the fast filter under a new name is the built-in "fast": refused (item 14, relays-presets-dedupe.spec)
    await page.getByRole('button', { name: /^(filter|edit)$/ }).click()
    await page.getByLabel('preset name').fill('my test preset')
    await page.getByRole('button', { name: 'save as preset' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'the built-in preset “fast”' })).toBeVisible()
    // narrow it with a rule of its own (a NIP), then it saves
    await page.getByLabel('preset name').fill('')
    await page.keyboard.press('Escape')
    const f = Buffer.from(
      JSON.stringify({
        mode: 'and',
        items: [
          { f: 'state', op: 'in', v: ['online'] },
          { f: 'nips', op: 'all', v: [11] },
        ],
      }),
    ).toString('base64url')
    await page.goto(`/relays/?f=${f}&sort=open:desc`)
    await expect(scroll.locator('tbody tr[data-url]').first()).toBeVisible()
    await page.getByRole('button', { name: /^(filter|edit)$/ }).click()
    await page.getByLabel('preset name').fill('my test preset')
    await page.getByRole('button', { name: 'save as preset' }).click()
    await expect(page.getByRole('button', { name: 'my test preset' })).toBeVisible()

    await page.reload()
    await expect(page.getByRole('button', { name: 'my test preset' })).toBeVisible()
    await expect(page).toHaveURL(/sort=open/)
  })

  test('switches views and hides empty columns via the picker', async ({ page }) => {
    await page.goto('/relays/?view=cards')
    await expect(page.locator('.card').first()).toBeVisible()
    await page.getByRole('group', { name: 'view' }).getByRole('button', { name: 'charts' }).click()
    await expect(page.getByRole('img', { name: /histogram/ })).toBeVisible()
    await page.getByRole('group', { name: 'view' }).getByRole('button', { name: 'map' }).click()
    await expect(page.locator('.map[data-map-panel] .napplet-slot')).toBeVisible()
    await expect(
      page.getByRole('group', { name: 'view' }).getByRole('button', { name: 'globe' }),
    ).toHaveCount(0)
    await page.getByRole('group', { name: 'view' }).getByRole('button', { name: 'table' }).click()
    await page.getByRole('button', { name: 'columns' }).click()
    await page.getByRole('checkbox', { name: /^state/ }).uncheck()
    await expect(page).toHaveURL(/cols=/)
    await expect(page.getByRole('columnheader', { name: /^state/ })).toHaveCount(0)
  })

  test('ignores hostile URL state', async ({ page }) => {
    await page.goto('/relays/?f=%21%21&sort=evil:asc&view=%3Cscript%3E&cols=x')
    await expect(page.getByTestId('relays-scroll').locator('tbody tr[data-url]').first()).toBeVisible()
  })
})
