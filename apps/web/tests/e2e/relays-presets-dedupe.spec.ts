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

// A preset's identity is its content: saving, importing or creating a copy of an existing preset (built-in or
// yours) is refused with what it matches, and offers to open or rename that preset instead.
test('presets: duplicates are refused with open and rename', async ({ page }) => {
  await page.goto('/relays/')
  await expect(page.getByTestId('relays-scroll').locator('tbody tr[data-url]').first()).toBeVisible()
  await page.getByRole('button', { name: 'columns' }).click()
  const pop = page.getByRole('dialog', { name: 'columns' })
  const name = pop.getByRole('textbox', { name: 'column set name' })

  // the default columns are the built-in "default" set
  await name.fill('mine')
  await pop.getByRole('button', { name: 'save set' }).click()
  const note = pop.getByRole('status')
  await expect(note).toContainText('the built-in preset “default”')
  await expect(note.getByRole('button', { name: /^rename it/ })).toHaveCount(0)
  expect(await setNames(page, 'column set')).not.toContain('mine')

  // a set of your own saves once; the same columns again are refused, and can be renamed from the message
  await pop.getByRole('checkbox', { name: 'seen', exact: true }).uncheck()
  await name.fill('mine')
  await pop.getByRole('button', { name: 'save set' }).click()
  await expect.poll(() => setNames(page, 'column set')).toContain('mine')
  await name.fill('without seen')
  await pop.getByRole('button', { name: 'save set' }).click()
  await expect(note).toContainText('your preset “mine”')
  await note.getByRole('button', { name: 'rename it to “without seen”' }).click()
  const after = await setNames(page, 'column set')
  expect(after).toContain('without seen')
  expect(after).not.toContain('mine')

  // "open it" applies the matching preset
  await pop.getByRole('checkbox', { name: 'seen', exact: true }).check()
  await name.fill('again')
  await pop.getByRole('button', { name: 'save set' }).click()
  await note.getByRole('button', { name: 'open it' }).click()
  await expect(page).toHaveURL(/cols=host%2Cstate%2Clast%2Copen|cols=host,state,last,open/)
})

test('presets: an imported link that duplicates a preset opens it and says so', async ({ page }) => {
  const fast = {
    mode: 'and',
    items: [
      { f: 'open', op: 'lt', v: '400' },
      { f: 'state', op: 'in', v: [' Online'] },
    ],
  }
  await page.goto(`/relays/?import=${encodeURIComponent(JSON.stringify({ name: 'speedy', filter: fast }))}`)
  await expect(page.getByRole('status').filter({ hasText: 'the built-in preset “fast”' })).toBeVisible()
  await expect(page).toHaveURL(/preset=fast/)
  await expect(page.getByRole('button', { name: 'speedy' })).toHaveCount(0)
})
