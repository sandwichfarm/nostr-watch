import { expect, test, type Page } from '@playwright/test'

// Lateral moves between relay sub-pages (M7.4): the head (title, vitals, tab strip) stays still; the tab body
// slides in from the side of the clicked tab. Reduced motion fades; off is instant. Needs a test build (?e2e).
const RELAY = '/relays/wss/2-25-5-92.sslip.io/'

/** Sample, every frame until `ms`, the horizontal offset of the NEW page's tab body and of its <h1>. */
const sample = (page: Page, ms = 1500) =>
  page.evaluate(
    (ms) =>
      new Promise<{ body: number[]; head: number[]; opacity: number[] }>((done) => {
        const out = { body: [] as number[], head: [] as number[], opacity: [] as number[] }
        const t0 = performance.now()
        const tx = (el: Element | null) => (el ? new DOMMatrix(getComputedStyle(el).transform).m41 : 0)
        const step = () => {
          const main = document.querySelector('main:not(.choreo-ghost)')
          const body = main?.querySelector('.relay-body')
          if (body && (body as HTMLElement).dataset.sampled == null) {
            out.body.push(tx(body))
            out.head.push(tx(main!.querySelector('h1')))
            out.opacity.push(Number(getComputedStyle(main!).opacity))
          }
          if (performance.now() - t0 < ms) requestAnimationFrame(step)
          else done(out)
        }
        // ignore the current page's body: only the one swapped in counts
        document.querySelector('main .relay-body')?.setAttribute('data-sampled', '')
        requestAnimationFrame(step)
      }),
    ms,
  )

// a tab's text is its label, optionally followed by its badge (audit carries "opt-in")
const tab = (page: Page, label: string) =>
  page.locator('main:not(.choreo-ghost) nav.tabs a', { hasText: new RegExp(`^${label}(opt-in)?$`) })

test('a tab to the right slides in from the right; a tab to the left from the left; the head stays', async ({
  page,
}) => {
  await page.goto(`${RELAY}?e2e&motion=full`)
  await page.waitForFunction(() => !(window as any).__nwChoreo?.current?.())
  let s = sample(page)
  await tab(page, 'info').click()
  await expect(page).toHaveURL(/\/info\/$/)
  let r = await s
  expect(Math.max(...r.body)).toBeGreaterThan(5)
  expect(Math.min(...r.body)).toBeGreaterThanOrEqual(0)
  expect(r.head.every((x) => x === 0)).toBe(true)
  expect(r.body.at(-1)).toBe(0)

  s = sample(page)
  await tab(page, 'checks').click()
  await expect(page).toHaveURL(/\/checks\/$/)
  r = await s
  expect(Math.min(...r.body)).toBeLessThan(-5)
  expect(Math.max(...r.body)).toBeLessThanOrEqual(0)
  expect(r.head.every((x) => x === 0)).toBe(true)
  expect(r.body.at(-1)).toBe(0)
  await expect(page.locator('main')).toHaveCount(1)
  // no horizontal overflow left behind
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' })
  test('a tab move fades without sliding', async ({ page }) => {
    await page.goto(`${RELAY}?e2e`)
    const s = sample(page)
    await tab(page, 'geo').click()
    await expect(page).toHaveURL(/\/geo\/$/)
    const r = await s
    expect(r.body.every((x) => x === 0)).toBe(true)
    expect(Math.min(...r.opacity)).toBeLessThan(1)
    expect(r.opacity.at(-1)).toBe(1)
  })
})

test('motion off: a tab move is instant', async ({ page }) => {
  await page.goto(`${RELAY}?e2e&motion=off`)
  const s = sample(page, 800)
  await tab(page, 'audit').click()
  await expect(page).toHaveURL(/\/audit\/$/)
  const r = await s
  expect(r.body.every((x) => x === 0)).toBe(true)
  expect(r.opacity.every((x) => x === 1)).toBe(true)
  // the pre-paint prefs on <html> survive the soft navigation
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'off')
})
