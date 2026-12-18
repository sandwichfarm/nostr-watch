import { expect, test, type Page } from '@playwright/test'
import { newKey, startMockRelay, type MockRelay } from './helpers/mock-relay'

// Regressions for three owner reports. The fixture carries a multi-network daily monitor (Fisherman: clearnet, fips,
// i2p, tor; frequency 1d) and the tor, i2p and fips relays it reports, as the production build does.

const FISHERMAN = '58faef87b34208c74ed36008eb3621a2a91f360c075c83b88e5348ea949df2d7'
const FLEET = [
  '9bbbb845e5b6c831c29789900769843ab43bb5047abe697870cb50b6fc9bf923',
  '9b85d54cc4bc886d60782f80d676e41bc637ed3ecc73d2bb5aabadc499d6a340',
  '9bb7cd94d7b688a4070205d9fb5e9cca6bd781fe7cabe780e19fdd23a036e0a1',
  '9ba6484003e8e88600f97ebffd897b2fe82753082e8e0cd8ea19aac0ff2b712b',
  '9ba1d7892cd057f5aca5d629a5a601f64bc3e0f1fc6ed9c939845e25d5e1e254',
  '9bac3d58ef5a34c7c4a9b05b07c98e4afc56655542387b4d36c9d270f898592e',
  '9ba0ce3dcc28c26da0d0d87fa460c78b602a180b61eb70b62aba04505c6331f4',
  '9ba046db56b8e6682c48af8d6425ffe80430a3cd0854d95381af27c5d27ca0f7',
]

let relay: MockRelay
test.beforeEach(async () => {
  relay = await startMockRelay()
})
test.afterEach(async () => {
  await relay.close()
})

const openMonitors = async (page: Page) => {
  await page.goto(`/monitors/?motion=off&nw-test-relay=${encodeURIComponent(relay.url)}`)
  await expect(page.locator('[data-static-table="monitors"]')).toHaveCount(0)
  await expect(page.locator('[data-monitors-live="on"]')).toHaveCount(1, { timeout: 15_000 })
}
const fisherman = (page: Page) => page.locator(`tr[data-pubkey="${FISHERMAN}"]`)

test('bug 1: Fisherman is active and in use, also after another monitor answers live', async ({ page }) => {
  await openMonitors(page)
  await expect(fisherman(page).locator('.state')).toHaveText('on schedule')
  await expect(fisherman(page).getByRole('checkbox')).toBeChecked()
  await expect(fisherman(page)).toContainText('tor')

  // a monitor announced now answers live; the relays say nothing new about Fisherman, whose snapshot judgement stands
  // (it was judged at now, a day past the fixture, and read as inactive)
  const sk = newKey()
  const at = Math.floor(Date.now() / 1000)
  const a = relay.publish(
    {
      kind: 10166,
      created_at: at,
      tags: [
        ['frequency', '3600'],
        ['c', 'open'],
        ['n', 'clearnet'],
      ],
    },
    sk,
  )
  relay.publish({ kind: 30166, created_at: at, tags: [['d', 'wss://live.example/']] }, sk)
  await expect(page.locator(`tr[data-pubkey="${a.pubkey}"]`)).toHaveCount(1, { timeout: 15_000 })
  await expect(page.locator(`tr[data-pubkey="${a.pubkey}"] .state`)).toHaveText('on schedule')
  await expect(fisherman(page).locator('.state')).toHaveText('on schedule')
})

test('bug 2: a ticked monitor stays chosen across reload and navigation, and is counted', async ({
  page,
}) => {
  await openMonitors(page)
  const pk = FLEET[0]!
  const box = page.locator(`tr[data-pubkey="${pk}"]`).getByRole('checkbox')
  await expect(box).toBeChecked()
  await box.uncheck()
  await expect(page.locator('.mode-note')).toContainText('your choice')
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('nw.prefs.v1') ?? '{}'))
  expect(stored['monitors.selected']).not.toContain(pk)
  expect(stored['monitors.selected']).toContain(FISHERMAN)
  const n = stored['monitors.selected'].length as number
  await expect(page.locator('.statusbar [data-mon-n]')).toHaveText(new RegExp(`/${n}$`))

  await page.reload()
  await expect(page.locator('[data-static-table="monitors"]')).toHaveCount(0)
  await expect(box).not.toBeChecked()
  await expect(fisherman(page).getByRole('checkbox')).toBeChecked()
  await expect(page.locator('.mode-note')).toContainText(`your choice · ${n} monitors`)

  // in-app navigation away and back
  await page.locator('header a[href="/relays/"]').first().click()
  await expect(page).toHaveURL(/\/relays\/$/)
  await expect(page.locator('.statusbar [data-mon-n]')).toHaveText(new RegExp(`/${n}$`))
  await page.locator('header a[href="/monitors/"]').first().click()
  await expect(page).toHaveURL(/\/monitors\//)
  await expect(page.locator(`tr[data-pubkey="${pk}"]`).getByRole('checkbox')).not.toBeChecked()

  // a monitor ticked whose relays the build never counted is counted live, never left at 0
  await openMonitors(page)
  const sk = newKey()
  const at = Math.floor(Date.now() / 1000)
  const a = relay.publish(
    {
      kind: 10166,
      created_at: at,
      tags: [
        ['frequency', '3600'],
        ['c', 'open'],
        ['n', 'clearnet'],
      ],
    },
    sk,
  )
  for (const h of ['one', 'two', 'three'])
    relay.publish({ kind: 30166, created_at: at, tags: [['d', `wss://${h}.example/`]] }, sk)
  const row = page.locator(`tr[data-pubkey="${a.pubkey}"]`)
  await expect(row).toHaveCount(1, { timeout: 15_000 })
  await row.getByRole('checkbox').check()
  await expect(row.locator('td.mon-count')).toHaveText('3', { timeout: 15_000 })
})

test('bug 3: "network is any of tor" lists the tor relays, also with chosen monitors that check no tor', async ({
  page,
}) => {
  const f = (items: unknown[]) => Buffer.from(JSON.stringify({ mode: 'and', items })).toString('base64url')
  const tor = { f: 'network', op: 'in', v: ['tor'] }
  const online = { f: 'state', op: 'in', v: ['online'] }
  await page.goto(`/relays/?motion=off&f=${f([tor])}`)
  await expect(page.locator('[data-shown-n]').first()).toHaveText('3')
  await expect(page.locator('table[aria-label="relays"] tbody tr').first()).toContainText('.onion')

  // the visitor's monitors are the fleet only (clearnet): the tor relays, reported by Fisherman alone, stay online
  await page.evaluate(
    (v) => localStorage.setItem('nw.prefs.v1', JSON.stringify({ 'monitors.selected': v })),
    FLEET,
  )
  await page.goto(`/relays/?motion=off&f=${f([online, tor])}`)
  await expect(page.locator('[data-shown-n]').first()).toHaveText('3')
  await page.waitForTimeout(1000)
  await expect(page.locator('[data-shown-n]').first()).toHaveText('3')
  expect(new URL(page.url()).searchParams.get('f')).toBe(f([online, tor]))
})
