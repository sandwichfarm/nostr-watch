import { expect, test, type Page } from '@playwright/test'
import { startMockRelay, type MockRelay } from './helpers/mock-relay'

// The default order of /relays/ is last seen, newest first: the same on the static page and in the island, left out
// of the URL, and calm under live reports (islands/relays/order-hold.ts).
let relay: MockRelay
test.beforeEach(async () => {
  relay = await startMockRelay()
})
test.afterEach(async () => {
  await relay.close()
})
const now = () => Math.floor(Date.now() / 1000)
const keys = (page: Page, n = 12) =>
  page.$$eval(
    '.viewhost [data-key]',
    (els, k) => els.slice(0, k).map((e) => (e as HTMLElement).dataset.url),
    n,
  )
const sorted = (page: Page) => page.locator('th[aria-sort]')

test('the static rows and the island show the same order, newest report first', async ({ page, browser }) => {
  const plain = await (await browser.newContext({ javaScriptEnabled: false })).newPage()
  await plain.goto('/relays/')
  const before = await plain.$$eval('[data-relay-table] tbody tr', (trs) =>
    trs.slice(0, 12).map((t) => (t as HTMLElement).dataset.relay),
  )
  await plain.context().close()
  expect(before).toHaveLength(12)
  await page.goto(`/relays/?nw-test-relay=${encodeURIComponent(relay.url)}`)
  await expect(sorted(page)).toContainText('last seen')
  await expect(sorted(page)).toHaveAttribute('aria-sort', 'descending')
  expect(await keys(page)).toEqual(before)
  // an interaction writes the state to the URL, without the default sort; the cards keep the order
  await page.getByRole('button', { name: 'cards', exact: true }).click()
  await expect(page.locator('.cards .card').first()).toBeVisible()
  expect(page.url()).toContain('view=cards')
  expect(page.url()).not.toContain('sort=')
  expect(await keys(page)).toEqual(before)
})

test('a sort in the URL wins over the default', async ({ page }) => {
  await page.goto(`/relays/?sort=open:asc&nw-test-relay=${encodeURIComponent(relay.url)}`)
  await expect(sorted(page)).toContainText('open')
  await expect(sorted(page)).toHaveAttribute('aria-sort', 'ascending')
})

test('live reports update values in place; rows move only once the pointer and the focus have left', async ({
  page,
}) => {
  const { pubkey } = relay.push30166('wss://unlisted.example', { open: 1, read: 1, write: 1 }, now())
  await page.addInitScript(
    (pk) => localStorage.setItem('nw.prefs.v1', JSON.stringify({ 'monitors.selected': [pk] })),
    pubkey,
  )
  await page.goto(`/relays/?preset=all&nw-test-relay=${encodeURIComponent(relay.url)}`)
  await expect(sorted(page)).toContainText('last seen')
  await relay.subscribed(30166)
  const order = await keys(page)
  const target = order[6]!
  const row = page.locator(`.viewhost tr[data-url="${target}"]`)

  await page.locator('.viewhost tbody tr[data-key] td[data-col="state"]').nth(2).hover()
  // bursts over more than the 5 s interval, with overlapping flashes
  for (let i = 0; i < 9; i++) {
    relay.push30166(target, { open: 300 + i, read: 40, write: 50 }, now() + i)
    await expect(row.locator('[data-col="open"]')).toHaveText(String(300 + i))
    expect(await keys(page)).toEqual(order)
    await page.waitForTimeout(700)
  }
  // keyboard focus holds the order too
  await page.keyboard.press('Tab')
  await page.locator('.viewhost tbody a.host-link').nth(2).focus()
  await page.mouse.move(5, 5)
  await page.keyboard.press('Tab') // to the next row: still inside
  await page.waitForTimeout(1500)
  expect(await keys(page)).toEqual(order)
  await page.evaluate(() => (document.activeElement as HTMLElement).blur())
  await expect.poll(async () => (await keys(page))[0]).toBe(target)
})
