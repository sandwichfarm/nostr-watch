import { expect, test } from '@playwright/test'
import { mockApi } from './helpers/mock-api'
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

// the service worker's fetches (a relay's live NIP-11 document) bypass page.route
test.use({ serviceWorkers: 'block' })

for (const path of PAGES) {
  test(`choreography covers every element and settles without shifts: ${path}`, async ({ page }) => {
    // the build's own data only: a live report landing mid-measurement widens a count ("9" → "10"), which is
    // an update, not the choreography moving things. Requests stay unanswered, so no panel fills in or fails meanwhile
    await page.routeWebSocket(/^wss?:/, () => {})
    await page.route(
      (u) => u.hostname !== '127.0.0.1',
      () => {},
    )
    await mockApi(page, ['wss://r0.example']) // the api serves: no fallback note joins the page
    await page.goto(`${path}?e2e&motion=full`)
    const { orphans, checked } = await choreoOrphans(page)
    expect(checked).toBeGreaterThan(5)
    expect(orphans).toEqual([])
    await page.evaluate(() => (window as any).__nwChoreo.current().play())
    expect(await layoutShift(page)).toEqual([])
    expect(await clsScore(page)).toBeLessThan(0.02)
  })
}
