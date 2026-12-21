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
  await expect(star).toHaveAttribute('data-on', '')
  await expect(page.locator('[data-relay-lists="wss://atlas.example/"]')).toHaveAttribute('data-count', '2')
  await star.click()
  await expect(dialog).toHaveAccessibleName('your lists')
  await expect(dialog.getByRole('list', { name: 'lists with this relay' })).toContainText('favorites')
  await dialog.getByRole('button', { name: 'close dialog' }).click()
  await page.locator('[data-add-relay="wss://atlas.example/"]').click()
  await expect(dialog).toHaveAccessibleName('add to a list')
  await expect(dialog.getByRole('button', { name: /favorites/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(dialog.getByRole('button', { name: 'remove & publish' })).toBeVisible()
  expect(sent).toHaveLength(1)
})

test("the lists marker reviews a relay's lists, removes it from one and then from all after confirming", async ({
  page,
}) => {
  const { sent, signIn, publications } = await accountFixture(page)
  await directory(page)
  await signIn()
  const marker = page.locator('[data-relay-lists="wss://garden.example/"]')
  await expect(marker).toHaveAttribute('data-count', '2')
  await expect(page.locator('[data-add-favorites="wss://garden.example/"]')).toHaveAttribute('data-on', '')
  await marker.click()
  const dialog = page.getByRole('dialog', { name: 'your lists' })
  const lists = dialog.getByRole('list', { name: 'lists with this relay' })
  await expect(lists.getByRole('listitem')).toHaveCount(2)
  await expect(lists).toContainText('read / write relays')
  await expect(lists).toContainText('favorites')
  await dialog.getByRole('button', { name: 'remove from favorites' }).click()
  await expect(dialog.getByRole('status')).toContainText('removed from favorites')
  expect(sent).toHaveLength(1)
  expect([...publications.values()][0]!.tags).toEqual([
    ['d', 'favorites'],
    ['relay', urls[3]],
  ])
  await expect(lists.getByRole('listitem')).toHaveCount(1)
  await expect(page.locator('[data-add-favorites="wss://garden.example/"]')).not.toHaveAttribute('data-on')

  await dialog.getByRole('button', { name: 'remove from all lists' }).click()
  const confirm = dialog.getByRole('group', { name: 'confirm removal' })
  await expect(confirm).toContainText('Remove this relay from 1 list: read / write relays?')
  expect(sent).toHaveLength(1)
  await confirm.getByRole('button', { name: 'remove from list' }).click()
  await expect(dialog.getByRole('status')).toContainText('removed from read / write relays')
  expect(sent).toHaveLength(2)
  const relays = [...publications.values()][1]!
  expect(relays.kind).toBe(10002)
  expect(relays.tags.map((t) => t[1])).not.toContain(urls[0])
  await expect(dialog).toContainText('not on any of your lists')
  await expect(marker).toBeHidden()
})

test('remove from all lists signs one update per list after confirming', async ({ page }) => {
  const { sent, signIn, publications } = await accountFixture(page)
  await directory(page)
  await signIn()
  await page.locator('[data-relay-lists="wss://garden.example/"]').click()
  const dialog = page.getByRole('dialog', { name: 'your lists' })
  await expect(dialog.getByRole('listitem')).toHaveCount(2)
  await dialog.getByRole('button', { name: 'remove from all lists' }).click()
  const confirm = dialog.getByRole('group', { name: 'confirm removal' })
  await expect(confirm).toContainText('Remove this relay from 2 lists: read / write relays, favorites?')
  await confirm.getByRole('button', { name: 'cancel' }).click()
  expect(sent).toHaveLength(0)
  await dialog.getByRole('button', { name: 'remove from all lists' }).click()
  await confirm.getByRole('button', { name: 'remove from 2 lists' }).click()
  await expect(dialog.getByRole('status')).toContainText('removed from read / write relays, favorites')
  expect(sent).toHaveLength(2)
  const [relays, favorites] = [...publications.values()]
  expect(relays!.kind).toBe(10002)
  expect(relays!.tags.map((t) => t[1])).not.toContain(urls[0])
  expect(relays!.tags).toContainEqual(['r', urls[1], 'read'])
  expect(favorites!.tags).toEqual([
    ['d', 'favorites'],
    ['relay', urls[3]],
  ])
  await expect(dialog).toContainText('not on any of your lists')
  await expect(page.locator('[data-relay-lists="wss://garden.example/"]')).toBeHidden()
  await expect(page.locator('[data-add-favorites="wss://garden.example/"]')).not.toHaveAttribute('data-on')
})

test('each list in the review opens that list for editing', async ({ page }) => {
  await accountFixture(page).then(async ({ signIn }) => {
    await directory(page)
    await signIn()
  })
  await page.locator('[data-relay-lists="wss://lighthouse.example/"]').click()
  const dialog = page.getByRole('dialog', { name: 'your lists' })
  const link = dialog.getByRole('link', { name: 'Community' })
  await expect(link).toHaveAttribute('href', '/lists/?list=30002%3Acommunity')
  await link.click()
  await expect(page).toHaveURL(/\/lists\/\?list=30002%3Acommunity$/)
  await expect(page.getByRole('heading', { level: 2, name: 'Community' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'wss://lighthouse.example' })).toBeVisible()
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

test('row actions fade with distance from the hovered row', async ({ page }) => {
  await directory(page)
  const opacity = (name: string) =>
    page
      .locator(`[data-add-relay="wss://${name}.example/"]`)
      .evaluate((el) => Number(getComputedStyle(el).opacity))
  await page.locator('tr[data-url="wss://pool-3.example/"] td[data-col="state"]').hover()
  await expect.poll(() => opacity('pool-3')).toBe(1)
  await expect.poll(() => opacity('pool-2')).toBeCloseTo(0.8)
  await expect.poll(() => opacity('pool-4')).toBeCloseTo(0.8)
  await expect.poll(() => opacity('pool-1')).toBeCloseTo(0.6)
  await expect.poll(() => opacity('pool-7')).toBeCloseTo(0.2)
  await expect.poll(() => opacity('pool-12')).toBe(0)
})
