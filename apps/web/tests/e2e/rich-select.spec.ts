import AxeBuilder from '@axe-core/playwright'
import { test, expect, type Page } from '@playwright/test'
import { useRelaySnapshot } from './helpers/snapshot'

test.beforeEach(useRelaySnapshot)

// qol item 13: the shared rich dropdown (src/ui/RichSelect.svelte) in the relays toolbar: the column/field set
// chooser, the filter builder's field and operator pickers, and the "create preset" actions.
const f = (items: unknown[]) => Buffer.from(JSON.stringify({ mode: 'and', items })).toString('base64url')

async function load(page: Page, q = '') {
  await page.goto(`/relays/${q}`)
  await expect(page.locator('[data-static-relays]')).toHaveCount(0)
}
const serious = async (page: Page, sel: string) =>
  (
    await new AxeBuilder({ page })
      .include(sel)
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze()
  ).violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)

test('set chooser: grouped options with descriptions, type-to-filter, keyboard, Esc', async ({ page }) => {
  await load(page)
  await page.getByRole('button', { name: 'columns' }).click()
  const trigger = page.getByRole('combobox', { name: 'column set', exact: true })
  // the default columns are the built-in "default" set, so the trigger names it
  await expect(trigger).toContainText('default')
  await trigger.focus()
  await page.keyboard.press('ArrowDown')
  await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  const lb = page.getByRole('listbox', { name: 'column set', exact: true })
  await expect(lb.getByRole('group', { name: 'built-in' })).toBeVisible()
  await expect(lb.locator('[data-value="latency"]')).toContainText('open, read')
  expect(await serious(page, '.rs-panel')).toEqual([])

  // typing narrows; Enter picks; the panel closes and focus returns to the trigger
  const q = page.getByRole('combobox', { name: 'filter column set' })
  await expect(q).toBeFocused()
  await page.keyboard.type('lat')
  await expect(lb.locator('[data-value]')).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/cols=host%2Cstate%2Copen%2Cread|cols=host,state,open,read/)
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await expect(trigger).toBeFocused()
  await expect(trigger).toContainText('latency')

  // Esc closes without a change; arrows + Home/End move the highlight
  await page.keyboard.press('Enter')
  await page.keyboard.press('Home')
  const first = await q.getAttribute('aria-activedescendant')
  await page.keyboard.press('ArrowDown')
  expect(await q.getAttribute('aria-activedescendant')).not.toBe(first)
  await page.keyboard.press('Escape')
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await expect(trigger).toContainText('latency')
  await expect(page.getByRole('dialog', { name: 'columns' })).toBeVisible()
})

test('filter builder: the field and operator pickers are rich dropdowns', async ({ page }) => {
  await load(page, '?preset=all')
  await page.getByRole('button', { name: /^(filter|edit)$/ }).click()
  const pop = page.getByRole('dialog', { name: 'filter builder' })
  await pop.getByRole('button', { name: 'rule' }).click()
  const field = pop.getByRole('combobox', { name: 'field', exact: true })
  await field.click()
  // grouped like the column picker, each with its kind
  await expect(
    page.getByRole('listbox', { name: 'field', exact: true }).getByRole('group', { name: 'performance' }),
  ).toBeVisible()
  await page.keyboard.type('nip')
  await page.keyboard.press('Enter')
  await expect(field).toContainText('nips')
  await expect(pop.getByRole('combobox', { name: 'operator', exact: true })).toContainText('has all of')
  await pop.getByRole('combobox', { name: 'operator', exact: true }).click()
  await page
    .getByRole('listbox', { name: 'operator', exact: true })
    .getByRole('option', { name: /any of/ })
    .click()
  await pop.getByRole('combobox', { name: 'filter nips values' }).fill('11')
  await pop.getByRole('combobox', { name: 'filter nips values' }).press('Enter')
  await expect(page.getByLabel('active filters')).toContainText('nips has any of 11')
  expect(await serious(page, '[aria-label="filter builder"]')).toEqual([])
})

test('action: create preset → from current view saves the filter and the columns, once', async ({ page }) => {
  await load(page, `?f=${f([{ f: 'nips', op: 'all', v: [11, 59] }])}&cols=host,state,open,nips`)
  await page.getByRole('button', { name: 'columns' }).click()
  const dlg = page.getByRole('dialog', { name: 'columns' })
  const trigger = dlg.getByRole('combobox', { name: 'column set', exact: true })
  await trigger.click()
  const lb = page.getByRole('listbox', { name: 'column set', exact: true })
  await expect(lb.getByRole('group', { name: 'create preset' })).toBeVisible()
  await lb.getByRole('option', { name: /from current view/ }).click()
  const name = dlg.getByRole('textbox', { name: 'new preset name' })
  await expect(name).toBeFocused()
  await name.fill('nips 11+59')
  await dlg.getByRole('button', { name: 'create' }).click()
  await expect(dlg.getByRole('status')).toContainText('filters saved as preset “nips 11+59”')
  await expect(dlg.getByRole('status')).toContainText('columns saved as set “nips 11+59”')
  await expect(page.getByRole('button', { name: 'nips 11+59' })).toHaveAttribute('aria-pressed', 'true')
  await trigger.click()
  await expect(lb.getByRole('group', { name: 'yours' }).locator('[data-value]')).toContainText(['nips 11+59'])
  await page.keyboard.press('Escape')

  // the same view again is refused (item 14), naming both matches
  await trigger.click()
  await lb.getByRole('option', { name: /from current view/ }).click()
  await dlg.getByRole('textbox', { name: 'new preset name' }).fill('copy')
  await dlg.getByRole('button', { name: 'create' }).click()
  await expect(dlg.getByRole('status')).toContainText(
    'This matches your preset “nips 11+59” and your preset “nips 11+59”',
  )
})

test('action: create preset → new filters… guides field, condition, name, save; cancel restores', async ({
  page,
}) => {
  await load(page)
  const before = page.url()
  await page.getByRole('button', { name: 'columns' }).click()
  const open = async () => {
    await page.getByRole('combobox', { name: 'column set', exact: true }).click()
    await page
      .getByRole('listbox', { name: 'column set', exact: true })
      .getByRole('option', { name: /new filters/ })
      .click()
  }
  await open()
  const pop = page.getByRole('dialog', { name: 'filter builder' })
  const steps = pop.getByRole('group', { name: 'new preset steps' })
  await expect(steps.locator('[aria-current="step"]')).toHaveText('pick a field')
  // step 1: the field picker has focus; keyboard picks "software"
  const pick = pop.getByRole('combobox', { name: 'pick a field' })
  await expect(pick).toBeFocused()
  await page.keyboard.press('Enter')
  await page.keyboard.type('software')
  await page.keyboard.press('Enter')
  await expect(steps.locator('[aria-current="step"]')).toHaveText('set its condition')
  // step 2: a condition
  await pop.getByRole('listbox', { name: 'software values' }).getByRole('option').first().click()
  // step 3: name and save
  await pop.getByLabel('preset name').fill('guided')
  await expect(steps.locator('[aria-current="step"]')).toHaveText('name it and save')
  await pop.getByRole('button', { name: 'save as preset' }).click()
  await expect(page.getByRole('button', { name: 'guided' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel('active filters')).toContainText('software is any of')

  // cancel puts the previous filter back
  await page.goto(before)
  await expect(page.locator('[data-static-relays]')).toHaveCount(0)
  await expect(page.getByLabel('active filters')).toContainText('state is any of online')
  await page.getByRole('button', { name: 'columns' }).click()
  await open()
  await expect(page.getByLabel('active filters')).not.toContainText('state is any of online')
  await page.getByRole('group', { name: 'new preset steps' }).getByRole('button', { name: 'cancel' }).click()
  await expect(page.getByLabel('active filters')).toContainText('state is any of online')
})
