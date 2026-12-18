import { expect, test } from '@playwright/test'
import { mockApi } from './helpers/mock-api'
import { startMockRelay, type MockRelay } from './helpers/mock-relay'
import { choreoOrphans, clsScore, layoutShift } from './helpers/choreo'

// #19/#20 on real built pages: nothing pops in outside the choreography, nothing moves after it.
const RELAY = '/relays/wss/2-25-5-92.sslip.io/'
const PAGES = [
  '/',
  '/relays/',
  RELAY,
  `${RELAY}checks/`,
  `${RELAY}info/`,
  '/monitors/',
  '/operators/',
  '/software/',
  '/software/strfry/',
]

// Live data may rightly change a page at any moment (a report re-renders the relays table and its off-screen rows, the
// relay's own NIP-11 document is longer than the snapshot's). These specs are about the choreography, so the pages get
// a silent loopback relay and no outside requests.
let relay: MockRelay
test.beforeAll(async () => {
  relay = await startMockRelay()
})
test.afterAll(async () => {
  await relay.close()
})

for (const path of PAGES) {
  test(`choreography covers every element and settles without shifts: ${path}`, async ({ page, context }) => {
    // on the context: the site's service worker fetches the NIP-11 document, and page.route never sees that
    await context.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (route) => route.abort())
    await mockApi(page, ['wss://r0.example']) // the api serves: no fallback note joins the page
    await page.goto(`${path}?e2e&motion=full&nw-test-relay=${encodeURIComponent(relay.url)}`)
    const { orphans, checked } = await choreoOrphans(page)
    expect(checked).toBeGreaterThan(5)
    expect(orphans).toEqual([])
    await page.evaluate(() => (window as any).__nwChoreo.current().play())
    expect(await layoutShift(page)).toEqual([])
    expect(await clsScore(page)).toBeLessThan(0.02)
  })
}
