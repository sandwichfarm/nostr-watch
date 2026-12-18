import { expect, test } from '@playwright/test'
import { startMockRelay, type MockRelay } from './helpers/mock-relay'

// Home (mockups home.html): the live strip takes new NIP-66 reports from the live relays and pauses; the relay
// presets open the relays table with that preset. A test build honours ?nw-test-relay (a loopback mock relay).
let relay: MockRelay
test.beforeEach(async () => {
  relay = await startMockRelay()
})
test.afterEach(async () => {
  await relay.close()
})
const now = () => Math.floor(Date.now() / 1000)

test('the live strip shows the snapshot’s newest reports, takes each new report on top, and pauses', async ({
  page,
}) => {
  await page.goto(`/?nw-test-relay=${encodeURIComponent(relay.url)}`)
  const strip = page.locator('[data-home-live]')
  const rows = strip.locator('.livefeed > .ev')
  // the build's rows: six real reports from the snapshot, each a relay link
  await expect(rows).toHaveCount(6)
  await expect(rows.first().locator('a.host')).toHaveAttribute('href', /^\/relays\/wss?\//)
  await expect(rows.first()).toContainText(/^\d\d:\d\d:\d\d/)
  const box = await strip.boundingBox()

  await expect(strip).toHaveAttribute('data-live-ready', 'on')
  await relay.subscribed(30166)
  const t = now()
  relay.push30166('wss://live-one.example/', { open: 123, read: 40, write: 50 }, t)
  await expect(rows.first().locator('a.host')).toHaveText('live-one.example')
  await expect(rows.first().locator('a.host')).toHaveAttribute('href', '/relays/wss/live-one.example/')
  await expect(rows.first()).toContainText('123 ms')
  await expect(rows.first().locator('.state')).toHaveText('online')
  await expect(rows).toHaveCount(6)
  // rows are rewritten in place: the strip doesn't grow or move
  expect(await strip.boundingBox()).toEqual(box)

  const pause = strip.getByRole('button', { name: 'pause' })
  await pause.click()
  const resume = strip.getByRole('button', { name: 'resume' })
  await expect(resume).toHaveAttribute('aria-pressed', 'true')
  relay.push30166('wss://while-paused.example/', { open: 1, read: 1, write: 1 }, t + 1)
  await page.waitForTimeout(800)
  await expect(rows.first().locator('a.host')).toHaveText('live-one.example')
  await resume.click()
  await expect(pause).toHaveAttribute('aria-pressed', 'false')
  relay.push30166('wss://after-resume.example/', { open: 9, read: 1, write: 1 }, t + 2)
  await expect(rows.first().locator('a.host')).toHaveText('after-resume.example')
  await expect(rows.nth(1).locator('a.host')).toHaveText('live-one.example')
})

test('a relay preset opens the relays table with that preset applied', async ({ page }) => {
  await page.goto('/')
  const chips = page.locator('.preset-block .chips a.chip')
  await expect(chips).toHaveText([
    'online',
    'all',
    'fast',
    'community · nip-29',
    'paid',
    'auth · nip-42',
    'search · nip-50',
  ])
  await chips.filter({ hasText: 'fast' }).click()
  await page.waitForURL(/\/relays\/\?preset=fast$/)
  await expect(
    page.getByRole('group', { name: 'presets' }).getByRole('button', { name: 'fast' }),
  ).toHaveAttribute('aria-pressed', 'true')
})

test('the entry cards open their sections', async ({ page }) => {
  await page.goto('/')
  const entries = page.locator('main .entries > a.entry')
  await expect(entries).toHaveCount(4)
  await expect(entries.locator('svg.glyph')).toHaveCount(4)
  await entries.filter({ hasText: 'operators' }).click()
  await page.waitForURL('**/operators/')
})
