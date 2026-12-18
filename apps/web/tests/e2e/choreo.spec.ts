import { expect, test } from '@playwright/test'
import { choreoOrphans, clsScore, layoutShift } from './helpers/choreo'
import { useRelaySnapshot } from './helpers/snapshot'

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

for (const path of PAGES) {
  test(`choreography covers every element and settles without shifts: ${path}`, async ({ page }) => {
    // A live report can replace an offscreen virtual row between the two layout samples.
    if (path === '/relays/') await useRelaySnapshot({ page })
    await page.goto(`${path}?e2e&motion=full`)
    const { orphans, checked } = await choreoOrphans(page)
    expect(checked).toBeGreaterThan(5)
    expect(orphans).toEqual([])
    await page.evaluate(() => (window as any).__nwChoreo.current().play())
    expect(await layoutShift(page)).toEqual([])
    expect(await clsScore(page)).toBeLessThan(0.02)
  })
}
