import { expect, test, type FrameLocator, type Page } from '@playwright/test'

/** Console errors from any frame of the page that report a Content Security Policy violation. */
function cspViolations(page: Page): string[] {
  const seen: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error' && /Content Security Policy/i.test(m.text())) seen.push(m.text())
  })
  return seen
}

/** The napplet itself (the srcdoc frame inside the shell) drew something: a sized canvas or svg. */
async function expectRendered(shell: FrameLocator) {
  await expect(shell.locator('html[data-ready="true"]')).toHaveCount(1, { timeout: 15_000 })
  // Larger than the 300x150 default an unstyled iframe gets.
  const frame = shell.locator('#frame iframe')
  await expect
    .poll(async () => (await frame.boundingBox())?.width ?? 0, { timeout: 15_000 })
    .toBeGreaterThan(300)
  await expect
    .poll(async () => (await frame.boundingBox())?.height ?? 0, { timeout: 15_000 })
    .toBeGreaterThan(150)
  const napplet = shell.frameLocator('#frame iframe')
  const drawn = napplet.locator('canvas, svg').filter({ visible: true })
  await expect(drawn.first()).toBeVisible({ timeout: 15_000 })
  const sizes = await drawn.evaluateAll((els) =>
    els.map((e) => {
      const r = e.getBoundingClientRect()
      return r.width * r.height
    }),
  )
  expect(Math.max(...sizes)).toBeGreaterThan(200 * 100)
}

test('home monitors slot hosts the map napplet in a sandboxed frame and switches to the globe', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const csp = cspViolations(page)
  await page.goto('/')
  const slot = page.locator('[data-napplet-slot="home"]')
  await expect(slot).toHaveAttribute('data-current', 'monitor-map')
  const shell = page.frameLocator('[data-napplet-slot="home"] iframe')
  await expectRendered(shell)
  await expect(shell.locator('#frame iframe')).toHaveAttribute('sandbox', 'allow-scripts')
  // the panel head's map/globe switch (mockups home.js › monitorsPanel: .seg-ctl.xs) drives the slot
  const sw = page.getByRole('group', { name: 'monitor napplet' })
  await expect(sw.getByRole('button', { name: 'map' })).toHaveAttribute('aria-pressed', 'true')
  await sw.getByRole('button', { name: 'globe' }).click()
  await expect(slot).toHaveAttribute('data-current', 'monitor-globe')
  await expect(sw.getByRole('button', { name: 'globe' })).toHaveAttribute('aria-pressed', 'true')
  await expect(sw.getByRole('button', { name: 'map' })).toHaveAttribute('aria-pressed', 'false')
  await expectRendered(page.frameLocator('[data-napplet-slot="home"] iframe'))
  await page.reload()
  await expect(page.locator('[data-napplet-slot="home"]')).toHaveAttribute('data-current', 'monitor-globe')
  await expect(sw.getByRole('button', { name: 'globe' })).toHaveAttribute('aria-pressed', 'true')
  // the napplet fills the panel's 300 px host
  const host = await page.locator('.napplet-host').boundingBox()
  const frame = await page.locator('[data-napplet-slot="home"] iframe').boundingBox()
  expect(Math.round(host?.height ?? 0)).toBe(300)
  expect(Math.abs((frame?.height ?? 0) - (host?.height ?? 0))).toBeLessThanOrEqual(2)
  expect(errors).toEqual([])
  expect(csp).toEqual([])
})

test('home map napplet shows the snapshot’s monitors, judged as of the snapshot, not as of now', async ({
  page,
}) => {
  await page.goto('/')
  await page.evaluate(() => localStorage.removeItem('nw.slot.v1'))
  await page.reload()
  const napplet = page.frameLocator('[data-napplet-slot="home"] iframe').frameLocator('#frame iframe')
  await expect(napplet.getByTestId('selected')).toHaveAttribute('data-monitor', /^[0-9a-f]{64}$/, {
    timeout: 15_000,
  })
})

test('relays map view: the monitor-map relays layer in the mockup panel, drawn from the build snapshot', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const csp = cspViolations(page)
  await page.goto('/relays/?view=map')
  const panel = page.locator('.scrollpane.pad > .map[data-map-panel]')
  await expect(panel.locator('.legend .state.online')).toBeVisible()
  await expect(page.locator('.scrollpane.pad > p.muted.note')).toContainText(/\d+ relays with a geohash/)
  const shell = page.frameLocator('[data-napplet-slot="relays-map"] iframe')
  await expect(shell.locator('html[data-ready="true"]')).toHaveCount(1, { timeout: 15_000 })
  const napplet = shell.frameLocator('#frame iframe')
  const map = napplet.getByTestId('map')
  await expect(map).toHaveAttribute('data-relays', /^[1-9]\d*$/, { timeout: 15_000 })
  await expect(map).toHaveAttribute('data-monitors', /^[1-9]\d*$/)
  // the panel's look: no napplet toolbar, legend or scanlines
  await expect(napplet.getByRole('toolbar')).toHaveCount(0)
  await expect(napplet.locator('.mm-legend')).toHaveCount(0)
  await expect(napplet.locator('#app.flat')).toHaveCount(1)
  expect(errors).toEqual([])
  expect(csp).toEqual([])
})

test('the shell refuses unknown napplets', async ({ page }) => {
  await page.goto('/napplets/shell/?napplet=../../evil')
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'refused')
  await expect(page.locator('#refused')).toContainText('unknown napplet')
})
