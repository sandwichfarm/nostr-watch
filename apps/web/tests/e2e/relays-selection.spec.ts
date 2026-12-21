import { expect, test, type Page } from '@playwright/test'
import { accountFixture } from './helpers/account'
import { useRelaySnapshot } from './helpers/snapshot'

test.beforeEach(useRelaySnapshot)

const addresses = [
  'garden',
  'atlas',
  'lighthouse',
  'river',
  ...Array.from({ length: 80 }, (_, i) => `pool-${i}`),
]
const urls = addresses.map((name) => `wss://${name}.example`)

async function directory(page: Page) {
  await page.route('**/relays/data.json', (route) =>
    route.fulfill({
      json: {
        data: urls.map((url, i) => ({
          url: url + '/',
          state: 'online',
          lastSeen: 500 - i,
          network: i < 2 ? 'tor' : 'clearnet',
        })),
      },
    }),
  )
  await page.goto('/relays/?motion=off')
  await expect(page.locator('td.chk input').first()).toBeVisible()
}

test('select all includes virtual rows, indicates a partial selection and only deselects current matches', async ({
  page,
}) => {
  await directory(page)
  const all = page.getByRole('columnheader').getByRole('checkbox', { name: 'select all matching relays' })
  const one = page.getByRole('checkbox', { name: 'select atlas.example' })
  const bar = page.locator('.compare-bar')
  await one.check()
  await expect(all).toBeChecked({ indeterminate: true })
  await all.check()
  await expect(bar).toContainText('84 selected')
  await expect(bar.getByRole('button', { name: 'compare' })).toBeDisabled()
  const scroll = page.getByTestId('relays-scroll')
  await scroll.evaluate((el) => el.scrollTo(0, el.scrollHeight))
  await expect(page.getByRole('checkbox', { name: 'select pool-79.example' })).toBeChecked()
  await page.getByLabel('search relays').fill('pool-')
  await expect(all).toBeChecked()
  await all.uncheck()
  await expect(bar).toContainText('4 selected')
  await expect(bar.getByRole('link', { name: 'compare' })).toBeVisible()
  await page.getByLabel('search relays').clear()
  await expect(all).toBeChecked({ indeterminate: true })
  await bar.getByRole('button', { name: 'clear' }).click()
  await expect(all).not.toBeChecked()
  await expect(bar).toBeHidden()
})

test('row shortcut resumes through sign-in, confirms one favorite, and the chooser still offers favorites', async ({
  page,
}) => {
  const { sent, publications } = await accountFixture(page)
  await directory(page)
  const star = page.locator('[data-add-favorites="wss://atlas.example/"]')
  await star.click()
  const dialog = page.getByRole('dialog')
  await dialog
    .getByText(/browser extension/i)
    .first()
    .click()
  await expect(dialog).toHaveAccessibleName('add to favorites')
  await expect(dialog.getByRole('group', { name: 'choose a relay list' })).toHaveCount(0)
  await expect(dialog).toContainText('wss://atlas.example')
  await expect(dialog).toContainText('public list')
  expect(sent).toHaveLength(0)
  await dialog.getByRole('button', { name: 'add & publish' }).click()
  await expect(dialog.getByRole('status')).toContainText('added to favorites')
  expect([...publications.values()]).toMatchObject([
    {
      kind: 30002,
      tags: [
        ['d', 'favorites'],
        ['relay', urls[3]],
        ['relay', urls[0]],
        ['relay', urls[1]],
      ],
    },
  ])
  await dialog.getByRole('button', { name: 'done' }).click()
  await expect(star).toBeDisabled()
  await page.locator('[data-add-relay="wss://atlas.example/"]').click()
  await expect(dialog).toHaveAccessibleName('add to a list')
  await expect(dialog.getByRole('button', { name: /favorites/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(dialog.getByRole('button', { name: 'remove & publish' })).toBeVisible()
  expect(sent).toHaveLength(1)
})

test('batch actions sign once per list, including offscreen matches and skipping existing favorites', async ({
  page,
}) => {
  const { sent, signIn, publications } = await accountFixture(page)
  await directory(page)
  await signIn()
  await page.getByRole('checkbox', { name: 'select all matching relays' }).check()
  const bar = page.locator('.compare-bar')
  await bar.getByRole('button', { name: 'add to favorites' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('82 new · 2 already saved')
  await dialog.getByText('84 selected relays').click()
  await expect(dialog.getByText(urls.at(-1)!, { exact: true })).toBeAttached()
  await dialog.getByRole('button', { name: 'add & publish' }).click()
  await expect(dialog.getByRole('status')).toContainText('added to favorites')
  expect(sent).toHaveLength(1)
  const favorite = [...publications.values()][0]!
  expect(favorite.kind).toBe(30002)
  expect(favorite.tags[0]).toEqual(['d', 'favorites'])
  expect(
    favorite.tags
      .slice(1)
      .map((t) => t[1])
      .sort(),
  ).toEqual([...urls].sort())
  await dialog.getByRole('button', { name: 'done' }).click()

  await bar.getByRole('button', { name: 'add to a list' }).click()
  await expect(dialog.getByRole('button', { name: /favorites/ })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'add & publish' })).toBeDisabled()
  await dialog.getByRole('button', { name: /read \/ write relays/ }).click()
  await dialog.getByRole('button', { name: 'read', exact: true }).click()
  await dialog.getByRole('button', { name: 'add & publish' }).click()
  await expect(dialog.getByRole('status')).toContainText('added to read / write relays')
  expect(sent).toHaveLength(2)
  const list = [...publications.values()][1]!
  expect(list.kind).toBe(10002)
  expect(list.tags).toHaveLength(urls.length)
  expect(list.tags).toContainEqual(['r', urls[2], 'write'])
  expect(list.tags).toContainEqual(['r', urls.at(-1), 'read'])
})

test('phone selection and actions stay inside the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 680 })
  await directory(page)
  await page.getByRole('checkbox', { name: 'select all matching relays' }).check()
  for (const button of ['add to a list', 'add to favorites', 'compare', 'clear'])
    await expect(page.locator('.compare-bar').getByRole('button', { name: button })).toBeInViewport({
      ratio: 1,
    })
  await expect(page.locator('td.mrow [data-add-favorites]').first()).toBeInViewport({ ratio: 1 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})

test('search scopes each preset count and zero matches cannot be selected', async ({ page }) => {
  await directory(page)
  const preset = (name: string) =>
    page.getByRole('group', { name: 'presets' }).getByRole('button', { name: new RegExp(`^${name} `) })
  await expect(preset('tor')).toHaveAccessibleName('tor 2 relays')
  await expect(preset('fips')).toBeDisabled()
  await expect(preset('i2p')).toBeDisabled()
  await preset('tor').click()
  await expect(page.locator('tbody tr[data-url]')).toHaveCount(2)
  const input = page.getByLabel('search relays')
  await input.fill('pool-')
  await expect(preset('tor')).toBeDisabled()
  await expect(preset('all')).toHaveAccessibleName('all 80 relays')
  await input.fill('no matches')
  await expect(preset('all')).toBeDisabled()
  await expect(page.getByLabel('select all matching relays')).toBeDisabled()
  await page.getByRole('button', { name: 'clear filters' }).click()
  await expect(preset('tor')).toBeEnabled()
  await expect(preset('all')).toHaveAccessibleName('all 84 relays')
})
