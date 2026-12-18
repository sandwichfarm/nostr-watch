import { expect, test, type Page } from '@playwright/test'

// Preferences › motion › page transition (mockups js/choreo.js › CONCEPTS): each choice runs its own choreography on
// a soft navigation. Uses the test build's e2e hook (`window.__nwChoreo`, layouts/motion-boot.ts); `?vt=` is the
// pref's URL override for the visit.
type Summary = {
  mirror: boolean
  band: boolean
  filter: boolean
  edges: boolean
  center: boolean
  steps: boolean
  scales: number[]
}

/** Records the exit of the navigation in flight, every frame, until the page has swapped. */
async function watchExit(page: Page) {
  await page.evaluate(() => {
    const w = window as any
    w.__exit = null
    const summarise = (tl: any) => {
      const tw = tl.getChildren(true, true, false)
      return {
        mirror: tl.data === 'mirror',
        band: tw.some((t: any) => t.targets().some((e: Element) => e.classList?.contains('scanline'))),
        filter: tw.some((t: any) => String(t.vars.filter ?? '').includes('brightness')),
        edges: tw.some((t: any) => t.vars.stagger?.from === 'edges'),
        center: tw.some((t: any) => t.vars.stagger?.from === 'center'),
        steps: tw.some((t: any) => String(t.vars.ease ?? '').startsWith('steps')),
        scales: tw.map((t: any) => t.vars.scale).filter((s: unknown) => typeof s === 'number'),
      }
    }
    const tick = () => {
      const ex = w.__nwChoreo?.exiting?.()
      if (ex && !w.__exit) w.__exit = summarise(ex)
      if (!w.__exit) requestAnimationFrame(tick)
    }
    tick()
    w.__summarise = summarise
  })
}
const exitOf = (page: Page) => page.evaluate(() => (window as any).__exit as Summary | null)
const enterOf = (page: Page) =>
  page.evaluate(() => {
    const w = window as any
    const tl = w.__nwChoreo.current()
    return tl ? (w.__summarise(tl) as Summary) : null
  })

async function softNav(page: Page, concept: string) {
  await page.goto(`/about/?e2e&motion=full&vt=${concept}`)
  await page.waitForFunction(() => !!(window as any).__nwChoreo)
  expect(await page.evaluate(() => (window as any).__nwChoreo.concept())).toBe(concept)
  // the hard load's own enter has finished
  await page.waitForFunction(() => {
    const tl = (window as any).__nwChoreo.current()
    return !tl || tl.progress() === 1
  })
  await watchExit(page)
  await page
    .getByRole('navigation', { name: 'primary' })
    .getByRole('link', { name: /relays/ })
    .click()
  await page.waitForURL('**/relays/')
  await expect(page.locator('main:not(.choreo-ghost) h1')).toBeVisible()
}

test.describe('page transitions run on a soft navigation', () => {
  test('cascade: the mirrored exit, then the reading-order enter', async ({ page }) => {
    await softNav(page, 'cascade')
    expect((await exitOf(page))?.mirror).toBe(true)
    await page.waitForFunction(() => !!(window as any).__nwChoreo.current())
  })

  test('radiate: blocks grow from the click', async ({ page }) => {
    await softNav(page, 'radiate')
    const ex = await exitOf(page)
    expect(ex?.mirror).toBe(true)
    await page.waitForFunction(() => !!(window as any).__nwChoreo.current())
    const en = await enterOf(page)
    expect(en?.scales.length).toBeGreaterThan(0)
    expect(en!.scales.every((s) => s === 0.9 || s === 0.97)).toBe(true)
  })

  test('scan: a band sweeps the old page off, the new one switches on', async ({ page }) => {
    await softNav(page, 'scan')
    const ex = await exitOf(page)
    expect(ex).toMatchObject({ mirror: false, band: true, filter: true })
    await expect(page.locator('body > .scanline')).toHaveCount(1)
    await page.waitForFunction(() => !!(window as any).__nwChoreo.current())
    expect((await enterOf(page))?.filter).toBe(true)
  })

  test('deal: the old page recedes, the new one is dealt from the edges', async ({ page }) => {
    await softNav(page, 'deal')
    expect(await exitOf(page)).toMatchObject({ mirror: false, center: true })
    await page.waitForFunction(() => !!(window as any).__nwChoreo.current())
    expect((await enterOf(page))?.edges).toBe(true)
  })

  test('blocks: stepped wipes', async ({ page }) => {
    await softNav(page, 'blocks')
    expect(await exitOf(page)).toMatchObject({ mirror: true, steps: true })
    await page.waitForFunction(() => !!(window as any).__nwChoreo.current())
    expect((await enterOf(page))?.steps).toBe(true)
  })

  test('none: an instant swap, no choreography', async ({ page }) => {
    await softNav(page, 'none')
    expect(await exitOf(page)).toBeNull()
    expect(await enterOf(page)).toBeNull()
  })
})
