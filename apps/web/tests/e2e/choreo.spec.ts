import { expect, test } from '@playwright/test'
import { choreoOrphans, clsScore, layoutShift } from './helpers/choreo'

// #19/#20 on real built pages: nothing pops in outside the choreography, nothing moves after it.
const PAGES = ['/', '/relays/', '/relays/wss/2-25-5-92.sslip.io/', '/monitors/']

for (const path of PAGES) {
  test(`choreography covers every element and settles without shifts: ${path}`, async ({ page }) => {
    await page.goto(`${path}?e2e&motion=full`)
    const { orphans, checked } = await choreoOrphans(page)
    expect(checked).toBeGreaterThan(5)
    expect(orphans).toEqual([])
    await page.evaluate(() => (window as any).__nwChoreo.current().play())
    expect(await layoutShift(page)).toEqual([])
    expect(await clsScore(page)).toBeLessThan(0.02)
  })
}
