import { expect, test, type Page } from '@playwright/test'
import { startMockRelay, type MockRelay } from './helpers/mock-relay'
import { mockApi } from './helpers/mock-api'

// these specs expect /relays/ to open with its defaults: forget the view a previous step left (url-state.ts › rememberState)
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.removeItem('nw.view.relays.v1'))
})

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

test('initial catch-up immediately ranks the newest report even with the pointer in the rows', async ({
  page,
}) => {
  const urls = Array.from({ length: 100 }, (_, i) => `wss://r${i}.example/`)
  const target = urls.at(-1)!
  const live = urls[1]!
  const { pubkey } = relay.push30166('wss://unlisted.example', { open: 1, read: 1, write: 1 }, now())
  await page.addInitScript(
    (pk) => localStorage.setItem('nw.prefs.v1', JSON.stringify({ 'monitors.selected': [pk] })),
    pubkey,
  )
  await page.route('**/relays/data.json', (r) =>
    r.fulfill({
      json: { data: urls.map((url, i) => ({ url, state: 'online', lastSeen: now() - 4000 - i })) },
    }),
  )
  await mockApi(page, urls)
  let release!: () => void
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('https://api.nostr.watch/**/relays/detailed?**', async (r) => {
    await held
    await r.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: {
        relays: [
          { relayUrl: target, network: { value: 'fips' }, lastSeenAt: now(), rtt: { open: { value: 123 } } },
          { relayUrl: live, lastSeenAt: now() - 1800, rtt: { open: { value: 987 } } },
        ],
        total: 2,
      },
    })
  })
  await page.goto(`/relays/?motion=reduced&nw-test-relay=${encodeURIComponent(relay.url)}`)
  const first = page.locator('.viewhost tbody tr[data-url]').first()
  await expect(first).toHaveAttribute('data-url', urls[0]!)
  await first.locator('td.host').hover()
  await relay.subscribed(30166)
  // The earlier stream update holds the ordering while the pointer is in the rows.
  relay.push30166(live, { open: 71, read: 12, write: 22 }, now())
  const streamRow = page.locator(`tr[data-url="${live}"]`)
  await expect(streamRow.locator('[data-col="open"]')).toHaveText('71')
  await expect(streamRow).toHaveClass(/animate-flash/)
  await expect(streamRow).not.toHaveClass(/animate-flash/)
  await expect(first).toHaveAttribute('data-url', urls[0]!)
  const fips = page.getByRole('button', { name: /^fips / })
  await expect(fips).toBeDisabled()
  release()
  await expect(first).toHaveAttribute('data-url', target)
  await expect(streamRow).toHaveAttribute('aria-rowindex', '3')
  await expect(streamRow.locator('[data-col="open"]')).toHaveText('71')
  await expect(first.locator('[data-col="last"]')).toHaveText(/^\d+s$/)
  await expect(sorted(page)).toHaveAttribute('aria-sort', 'descending')
  await expect(fips).toBeEnabled()
  await expect(fips).toHaveAccessibleName('fips 1 relay')
  await expect(page.locator('.viewhost .animate-flash')).toHaveCount(0)
})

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
