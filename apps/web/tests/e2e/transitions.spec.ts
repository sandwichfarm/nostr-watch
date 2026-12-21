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

/** Records the exit of the navigation in flight and then the new page's enter, every frame. */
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
    // the enter too, on the frame it appears: at a fast speed it can finish (and be cleared) between two polls
    w.__enter = null
    const hardLoad = w.__nwChoreo?.current?.() ?? null
    const until = Date.now() + 20_000
    const tick = () => {
      const ex = w.__nwChoreo?.exiting?.()
      if (ex && !w.__exit) w.__exit = summarise(ex)
      const en = w.__exit && w.__nwChoreo?.current?.()
      if (en && en !== hardLoad && !w.__enter) w.__enter = summarise(en)
      if ((!w.__exit || !w.__enter) && Date.now() < until) requestAnimationFrame(tick)
    }
    tick()
    w.__summarise = summarise
  })
}
const exitOf = (page: Page) => page.evaluate(() => (window as any).__exit as Summary | null)
/** The enter recorded by watchExit, once it has played. */
async function enteredOf(page: Page) {
  await page.waitForFunction(() => !!(window as any).__enter)
  return page.evaluate(() => (window as any).__enter as Summary)
}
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
    expect(await enteredOf(page)).not.toBeNull()
  })

  test('radiate: blocks grow from the click', async ({ page }) => {
    await softNav(page, 'radiate')
    const ex = await exitOf(page)
    expect(ex?.mirror).toBe(true)
    const en = await enteredOf(page)
    expect(en?.scales.length).toBeGreaterThan(0)
    expect(en!.scales.every((s) => s === 0.9 || s === 0.97)).toBe(true)
  })

  test('scan: a band sweeps the old page off, the new one switches on', async ({ page }) => {
    await softNav(page, 'scan')
    const ex = await exitOf(page)
    expect(ex).toMatchObject({ mirror: false, band: true, filter: true })
    await expect(page.locator('body > .scanline')).toHaveCount(1)
    expect((await enteredOf(page))?.filter).toBe(true)
  })

  test('deal: the old page recedes, the new one is dealt from the edges', async ({ page }) => {
    await softNav(page, 'deal')
    expect(await exitOf(page)).toMatchObject({ mirror: false, center: true })
    expect((await enteredOf(page))?.edges).toBe(true)
  })

  test('blocks: stepped wipes', async ({ page }) => {
    await softNav(page, 'blocks')
    expect(await exitOf(page)).toMatchObject({ mirror: true, steps: true })
    expect((await enteredOf(page))?.steps).toBe(true)
  })

  test('none: an instant swap, no choreography', async ({ page }) => {
    await softNav(page, 'none')
    expect(await exitOf(page)).toBeNull()
    expect(await enterOf(page)).toBeNull()
  })
})
