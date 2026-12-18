import { test, expect } from '@playwright/test'
import { useRelaySnapshot } from './helpers/snapshot'

test.beforeEach(useRelaySnapshot)

// Column parity with the old GUI: the picker offers every column, grouped; a new column renders, sorts and
// keeps its place in the URL; a value no source carries shows the honest empty state.
test('column picker: grouped sections, NIP-11 limit and fee columns render and sort', async ({ page }) => {
  await page.goto('/relays/')
  const scroll = page.getByTestId('relays-scroll')
  await expect(scroll.locator('tbody tr[data-url]').first()).toBeVisible()
  await page.getByRole('button', { name: 'columns' }).click()
  const pop = page.getByRole('dialog', { name: 'columns' })
  for (const g of [
    'shown',
    'performance',
    'limits (nip-11)',
    'fees (nip-11)',
    'location & network',
    'nip-11 document',
  ])
    await expect(pop.locator('.cp-group', { hasText: g }).first()).toBeVisible()
  expect(await pop.getByRole('checkbox').count()).toBeGreaterThanOrEqual(45)

  await pop.getByRole('checkbox', { name: 'max subs', exact: true }).check()
  await pop.getByRole('checkbox', { name: 'isp', exact: true }).check()
  await pop.getByRole('checkbox', { name: 'admission fee', exact: true }).check()
  await expect(page).toHaveURL(/cols=[^&]*maxSubs/)
  // close the picker (it sits over the right-hand headers)
  await page.getByRole('button', { name: 'columns' }).click()
  await expect(pop).toHaveCount(0)

  const head = page.getByRole('columnheader', { name: /^max subs/ })
  await expect(head).toBeVisible()
  // values come from the relays' NIP-11 limitation; relays without one show the dash
  const cells = scroll.locator('td[data-col="maxSubs"]')
  const texts = await cells.allTextContents()
  expect(texts.some((t) => /^\d+$/.test(t.trim()))).toBe(true)
  expect(texts.some((t) => t.trim() === '—')).toBe(true)
  await expect(scroll.locator('td[data-col="isp"]').first()).not.toHaveText('')

  // sorting descending puts the largest limit first
  await head.click()
  await head.click()
  await expect(page).toHaveURL(/sort=maxSubs/)
  // the URL changes before the rows are drawn again: wait for the sorted header, and read the cells until they settle
  await expect(head).toHaveAttribute('aria-sort', 'descending')
  await expect(async () => {
    const nums = (await cells.allTextContents())
      .map((t) => Number(t.trim()))
      .filter((n) => Number.isFinite(n))
    expect(nums.length).toBeGreaterThan(0)
    expect(nums.slice(0, 5)).toEqual([...nums.slice(0, 5)].sort((a, b) => b - a))
  }).toPass({ timeout: 5_000 })

  // survives a reload
  await page.reload()
  await expect(page.getByRole('columnheader', { name: /^admission fee/ })).toBeVisible()
})

test('access column: "open" lines up with the paid and auth badges', async ({ page }) => {
  await page.goto('/relays/?cols=relay,access')
  const cells = page.getByTestId('relays-scroll').locator('td[data-col="access"] > span')
  const box = (text: RegExp) =>
    cells
      .filter({ hasText: text })
      .first()
      .evaluate((el) => {
        const range = document.createRange()
        range.selectNodeContents(el)
        const cs = getComputedStyle(el)
        return {
          x: range.getBoundingClientRect().x,
          size: cs.fontSize,
          height: el.getBoundingClientRect().height,
        }
      })
  const open = await box(/^open$/)
  expect(await box(/^(paid|auth)$/)).toEqual(open)
})
