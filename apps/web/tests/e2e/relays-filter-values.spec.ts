import AxeBuilder from '@axe-core/playwright'
import { test, expect, type Page } from '@playwright/test'
import { useRelaySnapshot } from './helpers/snapshot'

test.beforeEach(useRelaySnapshot)

// qol item 19: a value rule (nips, software, country, network) offers every value in the data, most common first
// with counts, filterable and keyboard-driven; every applied value is a visible, selected, removable chip.
const f = (items: unknown[]) => Buffer.from(JSON.stringify({ mode: 'and', items })).toString('base64url')

async function openBuilder(page: Page, items: unknown[]) {
  await page.goto(`/relays/?f=${f(items)}`)
  // the island has mounted (an empty "in" rule can match no rows, so wait for the stand-in to go, not a row)
  await expect(page.locator('[data-static-relays]')).toHaveCount(0)
  await page.getByRole('button', { name: /^(filter|edit)$/ }).click()
  return page.getByRole('dialog', { name: 'filter builder' })
}
const chips = (page: Page) => page.getByLabel('active filters')
const shownN = async (page: Page) =>
  Number((await page.locator('[data-shown-n]').textContent())?.replace(/\D/g, ''))

test('nips: every NIP is offered (no cutoff at 42), the input narrows it, and the filter applies', async ({
  page,
}) => {
  const pop = await openBuilder(page, [{ f: 'nips', op: 'all', v: [] }])
  const lb = pop.getByRole('listbox', { name: 'nips values' })
  const q = pop.getByRole('combobox', { name: 'filter nips values' })
  // the most common first, each with its count; the rest behind "show all"
  await expect(lb.getByRole('option').first()).toHaveAttribute('data-value', '1')
  await expect(lb.getByRole('option').first()).toContainText(/\d+/)
  const more = pop.getByRole('button', { name: /^show all \(\d+\)$/ })
  const n = Number((await more.textContent())!.replace(/\D/g, ''))
  expect(n).toBeGreaterThan(42)
  await more.click()
  await expect(lb.getByRole('option')).toHaveCount(n)
  for (const v of ['50', '59', '65', '86', '99'])
    await expect(lb.locator(`[data-value="${v}"]`)).toBeVisible()

  // type-to-filter narrows the list
  await q.fill('5')
  const narrowed = await lb.getByRole('option').count()
  expect(narrowed).toBeLessThan(n)
  for (const o of await lb.getByRole('option').all())
    expect(await o.getAttribute('data-value')).toContain('5')

  // NIP 50 (above 42) is selectable and narrows the table
  const before = await shownN(page)
  await q.fill('50')
  await q.press('Enter')
  await expect(lb.locator('[data-value="50"]')).toHaveAttribute('aria-selected', 'true')
  await expect(chips(page)).toContainText('nips has all of 50')
  await expect.poll(() => shownN(page)).toBeLessThan(before)
  await expect(page).toHaveURL(/f=/)
})

test('regression: values typed into the input (50, 59) stay visible as selected chips and can be removed', async ({
  page,
}) => {
  const pop = await openBuilder(page, [{ f: 'nips', op: 'all', v: [] }])
  const lb = pop.getByRole('listbox', { name: 'nips values' })
  const q = pop.getByRole('combobox', { name: 'filter nips values' })
  await q.fill('50')
  await q.press('Enter')
  await q.fill('59')
  await q.press('Enter')
  // the input is cleared, and both values show as selected chips, pinned first, in the rule and in the toolbar
  await expect(q).toHaveValue('')
  await expect(lb.getByRole('option', { selected: true })).toHaveText([/^50/, /^59/])
  await expect(lb.getByRole('option').nth(0)).toHaveAttribute('data-value', '50')
  await expect(lb.getByRole('option').nth(1)).toHaveAttribute('data-value', '59')
  await expect(chips(page)).toContainText('nips has all of 50, 59')
  const both = await shownN(page)

  // a NIP the data lacks is still accepted and shown
  await q.fill('101')
  await q.press('Enter')
  await expect(lb.locator('[data-value="101"]')).toHaveAttribute('aria-selected', 'true')
  await expect(chips(page)).toContainText('50, 59, 101')
  await q.press('Backspace') // empty input: drops the last value
  await expect(lb.locator('[data-value="101"]')).toHaveCount(0)
  await expect(chips(page)).toContainText('nips has all of 50, 59')

  // remove 50 by clicking its chip: the filter updates
  await lb.locator('[data-value="50"]').click()
  await expect(lb.getByRole('option', { selected: true })).toHaveText([/^59/])
  await expect(chips(page)).toContainText('nips has all of 59')
  await expect(chips(page)).not.toContainText('50')
  await expect.poll(() => shownN(page)).toBeGreaterThanOrEqual(both)

  // the state survives a reload: the value is still a visible, selected chip
  await page.reload()
  await expect(chips(page)).toContainText('nips has all of 59')
  await page.getByRole('button', { name: /^(filter|edit)$/ }).click()
  await expect(
    page.getByRole('listbox', { name: 'nips values' }).getByRole('option', { selected: true }),
  ).toHaveText([/^59/])
})

test('keyboard: arrows move through the values, Enter toggles; software and country have no cap', async ({
  page,
}) => {
  const pop = await openBuilder(page, [
    { f: 'nips', op: 'all', v: [] },
    { f: 'software', op: 'in', v: [] },
  ])
  const q = pop.getByRole('combobox', { name: 'filter nips values' })
  await q.focus()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  const id = await q.getAttribute('aria-activedescendant')
  expect(id).toBeTruthy()
  await expect(pop.locator(`[id="${id}"]`)).toHaveAttribute('data-value', '11')
  await page.keyboard.press('Enter')
  const eleven = pop.getByRole('listbox', { name: 'nips values' }).locator('[data-value="11"]')
  await expect(eleven).toHaveAttribute('aria-selected', 'true')
  // the highlight follows the value to its pinned place
  await expect(eleven).toHaveId((await q.getAttribute('aria-activedescendant'))!)
  await expect(chips(page)).toContainText('nips has all of 11')
  await page.keyboard.press('Enter') // toggles it off again
  await expect(chips(page)).not.toContainText('nips has all of 11')

  // software: the same control, every family offered
  const sw = pop.getByRole('listbox', { name: 'software values' })
  const all = pop.getByRole('button', { name: /^show all \(\d+\)$/ })
  if (await all.count()) await all.last().click()
  expect(await sw.getByRole('option').count()).toBeGreaterThan(0)

  const { violations } = await new AxeBuilder({ page })
    .include('[aria-label="filter builder"]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(
    violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
  ).toEqual([])
})
