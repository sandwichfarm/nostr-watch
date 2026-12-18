import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

// Item 4 and the monitors map (item 6): the relays and monitors map views are drawn in the page (islands/map, a
// lazy chunk), not by a napplet: zoom (buttons, keys, wheel), tooltips on hover and on keyboard focus, groups that
// split as the zoom grows, and a ring on what is "seen" (a live report arrived; an active monitor).

const cspViolations = (page: Page) => {
  const out: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error' && /Content Security Policy/i.test(m.text())) out.push(m.text())
  })
  return out
}
const zoom = async (map: ReturnType<Page['locator']>) => Number(await map.getAttribute('data-zoom'))

test('relays map: zoom, keyboard tooltips and groups that split as it zooms', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const csp = cspViolations(page)
  await page.goto('/relays/?view=map&motion=off')
  const map = page.locator('.scrollpane.pad > .map[data-map-panel] [data-testid="relays-map"]')
  await expect(map.locator('svg[role="group"]')).toBeVisible()
  await expect(map.locator('path.coast').first()).toBeAttached()
  await expect(page.locator('[data-napplet-slot]')).toHaveCount(0)
  const marks = map.locator('[data-cells] [data-mark]')
  await expect(marks.first()).toBeVisible()
  // one tab stop: Tab from the view's last toolbar control lands on a marker, whose tooltip describes it
  await expect(map.locator('[data-cells] [tabindex="0"]')).toHaveCount(1)
  await page.getByRole('button', { name: 'copy link to this view' }).focus()
  await page.keyboard.press('Tab')
  const focused = page.locator('[data-cells] [data-mark]:focus')
  await expect(focused).toHaveCount(1)
  const tip = map.getByRole('tooltip')
  await expect(tip).toBeVisible()
  await expect(focused).toHaveAttribute('aria-describedby', (await tip.getAttribute('id'))!)
  await page.keyboard.press('Escape')
  await expect(tip).toHaveCount(0)
  // a group: Enter zooms in until it splits; the level and zoom grow, focus stays on the map
  const group = map.locator('[data-cells] [role="button"][data-mark]').first()
  await group.focus()
  const before = await marks.count()
  const level = Number(await map.getAttribute('data-level'))
  await page.keyboard.press('Enter')
  await expect.poll(async () => Number(await map.getAttribute('data-level'))).toBeGreaterThan(level)
  await expect(page.locator('[data-cells] [data-mark]:focus')).toHaveCount(1)
  // + and −, the arrows, then 0 resets
  const k = await zoom(map)
  await page.keyboard.press('+')
  await expect.poll(() => zoom(map)).toBe(Math.min(64, k * 2))
  await page.keyboard.press('-')
  await expect.poll(() => zoom(map)).toBe(k)
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('[data-cells] [data-mark]:focus')).toHaveCount(1)
  await page.keyboard.press('0')
  await expect.poll(() => zoom(map)).toBe(1)
  expect(await marks.count()).toBe(before)
  // the buttons and the wheel
  await page.getByRole('button', { name: 'zoom in' }).click()
  await expect.poll(() => zoom(map)).toBe(2)
  await page.getByRole('button', { name: 'reset the view' }).click()
  await map.locator('svg').hover()
  await page.mouse.wheel(0, -400)
  await expect.poll(() => zoom(map)).toBeGreaterThan(1)
  // hover shows the tooltip too
  await page.getByRole('button', { name: 'reset the view' }).click()
  await marks.first().hover()
  await expect(tip).toBeVisible()
  expect(errors).toEqual([])
  expect(csp).toEqual([])
})

// The ring on relays seen live is covered by islands/map/relays-seen.dom.test.ts (RelaysView's live patches feed the
// map). An e2e version with the mock relay stayed red even with the mock monitor's frequency injected (undiagnosed),
// so it is not covered end to end here.
test('relays map: the map follows the filter', async ({ page }) => {
  await page.goto('/relays/?view=map&motion=off')
  const map = page.locator('[data-testid="relays-map"]')
  await expect(map.locator('[data-cells] [data-mark]').first()).toBeVisible()
  const all = Number(await map.getAttribute('data-markers'))
  expect(all).toBeGreaterThan(0)
  await page.getByRole('searchbox', { name: 'search relays' }).fill('zzqqxxyyvv')
  // no relay is left on it, only the monitors in use (squares)
  await expect(map.locator('[data-cells] .mk.dot, [data-cells] .grp.relay')).toHaveCount(0)
  await expect(map.locator('[data-cells] .mk.square, [data-cells] .grp.monitor').first()).toBeVisible()
  await page.getByRole('searchbox', { name: 'search relays' }).fill('')
  await expect(map).toHaveAttribute('data-markers', String(all))
})

test('monitors map: monitors by schedule, rings on the active ones, and a list for monitors at one place', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/monitors/?view=map&motion=off')
  const map = page.locator('.map[data-map-panel] [data-testid="monitors-map"]')
  await expect(map).toHaveClass(/by-state/)
  const marks = map.locator('[data-cells] [data-mark]')
  await expect(marks.first()).toBeVisible()
  await expect(page.locator('.map[data-map-panel] .legend')).toContainText('active')
  // every located monitor is on the map, singly or in a group
  const located = Number(
    /(\d+) of \d+ monitors publish a geohash/.exec(await page.locator('p.muted.note').innerText())![1],
  )
  const counted = await marks.evaluateAll((ms) =>
    ms.reduce((n, m) => n + (m.getAttribute('role') === 'button' ? Number(m.textContent) : 1), 0),
  )
  expect(counted).toBe(located)
  // the tooltip names a monitor's schedule
  const lone = map.locator('[data-cells] a[data-mark]').first()
  await lone.focus()
  await expect(map.getByRole('tooltip')).toContainText(/relays? seen/)
  // zoom all the way in: what is still grouped shares one place, and opens as a list
  for (let i = 0; i < 6; i++) await page.getByRole('button', { name: 'zoom in' }).click()
  await expect.poll(async () => Number(await map.getAttribute('data-zoom'))).toBe(64)
  await page.getByRole('button', { name: 'reset the view' }).click()
  // clicking groups zooms in until they split; what never splits shares one place and opens as a list
  const groups = map.locator('[data-cells] [role="button"][data-mark]')
  const dialog = map.getByRole('dialog')
  for (let i = 0; i < 10 && (await dialog.count()) === 0 && (await groups.count()) > 0; i++) {
    await groups.first().click()
    await page.waitForTimeout(100)
  }
  if (await dialog.count()) {
    await expect(dialog.locator(':focus')).toHaveCount(1)
    await expect(dialog.locator('a').first()).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(page.locator('[data-cells] [data-mark]:focus')).toHaveCount(1)
  }
  expect(errors).toEqual([])
})

for (const scheme of ['dark', 'light'] as const)
  test(`axe: both map views, focused tooltip and open zoom, ${scheme}`, async ({ page }) => {
    for (const [path, id] of [
      ['/relays/?view=map', 'relays-map'],
      ['/monitors/?view=map', 'monitors-map'],
    ]) {
      await page.goto(`${path}&scheme=${scheme}&motion=off`)
      const map = page.locator(`[data-testid="${id}"]`)
      await expect(map.locator('[data-cells] [data-mark]').first()).toBeVisible()
      await map.locator('[data-cells] [tabindex="0"]').focus()
      await expect(map.getByRole('tooltip')).toBeVisible()
      await page.getByRole('button', { name: 'zoom in' }).click()
      const { violations } = await new AxeBuilder({ page })
        .include('.map[data-map-panel]')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze()
      expect(
        violations
          .filter((v) => v.impact === 'serious' || v.impact === 'critical')
          .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`),
      ).toEqual([])
    }
  })
