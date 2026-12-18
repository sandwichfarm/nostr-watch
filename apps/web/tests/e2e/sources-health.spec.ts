import { expect, test } from '@playwright/test'
import { startMockRelay, type MockRelay } from './helpers/mock-relay'

// Source health (mockups sources.html): the NIP-66 subscriptions record their answers (sources/health-log.ts), and
// /sources/ shows them: nip-66's "last event", the events feed, the state, and the status-bar dot. A test build
// honours ?nw-test-relay (a loopback mock relay that answers every REQ with EOSE).
let relay: MockRelay
test.beforeAll(async () => {
  relay = await startMockRelay()
})
test.afterAll(async () => {
  await relay.close()
})
const now = () => Math.floor(Date.now() / 1000)
type Rec = {
  sources: { nip66?: { lastOk?: number; lat: [number, number][] } }
  log: { src: string; msg: string }[]
}
const record = (page: import('@playwright/test').Page) =>
  page.evaluate(() => JSON.parse(sessionStorage.getItem('nw.health.v1') ?? '{"sources":{},"log":[]}') as Rec)

test('a live NIP-66 subscription is recorded, and /sources/ shows its health', async ({ page }) => {
  const q = `?nw-test-relay=${encodeURIComponent(relay.url)}`
  // the home live strip's subscription: its answer lands in the record (kept for the visit)
  await page.goto(`/${q}`)
  await relay.subscribed(30166)
  await expect
    .poll(async () => (await record(page)).log.map((e) => `${e.src} ${e.msg}`))
    .toContain('nip66 subscription refreshed · 1/1 relays')

  await page.goto(`/sources/${q}`)
  const card = page.locator('.src-card[data-src="nip66"]')
  const feed = page.locator('[data-src-events] .ev')
  // the home strip's refresh, then the page's own probe: real rows, oldest first, no empty-state row
  await expect(feed.filter({ hasText: 'subscription refreshed · 1/1 relays' })).toHaveCount(2)
  await expect(feed.first().locator('span').nth(1)).toHaveText('nip-66')
  await expect(feed.first().locator('span').nth(1)).toHaveClass('ok-text')
  await expect(feed.first().locator('span').first()).toHaveText(/^−\d+:\d\d$/)
  await expect(page.locator('[data-src-events]')).not.toContainText('no source events yet')
  // the answers are the p50 samples and the last ok
  const rec = await record(page)
  expect(rec.sources.nip66?.lat.length).toBeGreaterThanOrEqual(2)
  expect(rec.sources.nip66?.lat.every(([, ms]) => ms >= 0 && ms < 15_000)).toBe(true)
  expect(Date.now() - (rec.sources.nip66?.lastOk ?? 0)).toBeLessThan(60_000)
  // a new report: "last event" moves from the snapshot's time to now
  const last = card.locator('time[data-last-event]')
  await expect(async () => {
    relay.push30166('wss://health.example/', { open: 10, read: 10, write: 10 }, now())
    await expect(last).toHaveText('just now', { timeout: 1500 })
  }).toPass()
  expect(Date.now() - Date.parse((await last.getAttribute('datetime')) ?? '')).toBeLessThan(60_000)
  // healthy: nip-66 is live, third in line behind the api, and the status bar's dot says live
  await expect(card.locator('[data-src-state]')).toHaveText('live')
  await expect(page.locator('.statusbar .src-seg .dot[data-src="nip66"]')).toHaveClass(/\blive\b/)
})
