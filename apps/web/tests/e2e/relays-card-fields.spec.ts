import { test, expect, type Page } from '@playwright/test'
import { useRelaySnapshot } from './helpers/snapshot'

test.beforeEach(useRelaySnapshot)

/** the names a set chooser (RichSelect, qol item 13) offers: open it, read the options, close it */
async function setNames(page: Page, name: string) {
  await page.getByRole('combobox', { name, exact: true }).click()
  const names = await page
    .getByRole('listbox', { name, exact: true })
    .locator('[data-value] .rs-t')
    .allTextContents()
  await page.keyboard.press('Escape')
  return names
}

// The cards view's picker is "fields": it drives what each card shows, keeps its own set (the table's columns
// are untouched), persists in the URL and saves card field sets that only the cards view offers.
test('cards: the fields picker changes the cards, persists, and saves a card field set', async ({ page }) => {
  await page.goto('/relays/?view=cards')
  const card = page.locator('.card').first()
  await expect(card).toBeVisible()
  await expect(page.getByRole('button', { name: 'columns' })).toHaveCount(0)
  // the default card set
  await expect(card.locator('[data-field="software"]')).toBeVisible()
  await expect(card.locator('[data-field="isp"]')).toHaveCount(0)

  await page.getByRole('button', { name: 'fields' }).click()
  const pop = page.getByRole('dialog', { name: 'fields' })
  await expect(pop.getByRole('heading', { name: 'card fields' })).toBeVisible()
  // identity slots are fixed: not offered
  await expect(pop.getByRole('checkbox', { name: 'state', exact: true })).toHaveCount(0)
  await pop.getByRole('checkbox', { name: 'software', exact: true }).uncheck()
  await pop.getByRole('checkbox', { name: 'isp', exact: true }).check()
  await expect(page).toHaveURL(/fields=/)
  await expect(page).not.toHaveURL(/cols=/)
  await expect(card.locator('[data-field="software"]')).toHaveCount(0)
  await expect(card.locator('[data-field="isp"] dt')).toHaveText('isp')

  // order: move isp to the front of the field area
  const order = async () =>
    card.locator('.card-fields .cf').evaluateAll((xs) => xs.map((x) => x.getAttribute('data-field')))
  for (let i = 0; i < 6; i++)
    await pop.getByRole('group', { name: 'isp order' }).getByRole('button', { name: 'move left' }).click()
  expect((await order())[0]).toBe('isp')

  // save it as a card field set
  await pop.getByRole('textbox', { name: 'field set name' }).fill('hosting')
  await pop.getByRole('button', { name: 'save set' }).click()
  await expect.poll(() => setNames(page, 'field set')).toContain('hosting')

  // reload: the field set survives; the table view's columns are still the defaults and offer no card sets
  await page.reload()
  await expect(page.locator('.card').first().locator('[data-field="isp"]')).toBeVisible()
  await page.getByRole('group', { name: 'view' }).getByRole('button', { name: 'table' }).click()
  await expect(page.getByRole('columnheader', { name: /^software/ })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: /^isp/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'columns' }).click()
  expect(await setNames(page, 'column set')).not.toContain('hosting')
})
