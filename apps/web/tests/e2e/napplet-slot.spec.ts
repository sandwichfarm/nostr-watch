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

test('home monitors slot hosts monitor-globe flat in a sandboxed frame and switches it to the globe (NAP-CONFIG projection)', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const csp = cspViolations(page)
  await page.goto('/')
  const slot = page.locator('[data-napplet-slot="home"]')
  await expect(slot).toHaveAttribute('data-current', 'flat')
  const iframe = page.locator('[data-napplet-slot="home"] iframe')
  // monitor-map is deprecated (PR #1024): monitor-globe draws the flat map
  await expect(iframe).toHaveAttribute('src', /[?&]napplet=monitor-globe&projection=flat/)
  const shell = page.frameLocator('[data-napplet-slot="home"] iframe')
  await expectRendered(shell)
  await expect(shell.locator('#frame iframe')).toHaveAttribute('sandbox', 'allow-scripts')
  const canvas = shell.frameLocator('#frame iframe').locator('canvas[data-projection]')
  await expect(canvas).toHaveAttribute('data-projection', 'flat', { timeout: 15_000 })
  // the panel head's map/globe switch (mockups home.js › monitorsPanel: .seg-ctl.xs) drives the slot
  const sw = page.getByRole('group', { name: 'monitor-globe napplet view' })
  await expect(sw.getByRole('button', { name: 'map' })).toHaveAttribute('aria-pressed', 'true')
  await sw.getByRole('button', { name: 'globe' }).click()
  await expect(slot).toHaveAttribute('data-current', 'globe')
  await expect(sw.getByRole('button', { name: 'globe' })).toHaveAttribute('aria-pressed', 'true')
  await expect(sw.getByRole('button', { name: 'map' })).toHaveAttribute('aria-pressed', 'false')
  // the shell starts the same napplet with projection: globe (its first NAP-CONFIG push)
  await expect(iframe).toHaveAttribute('src', /napplet=monitor-globe&projection=globe/)
  await expect(shell.locator('html')).toHaveAttribute('data-projection', 'globe')
  await expect(canvas).toHaveAttribute('data-projection', 'globe', { timeout: 15_000 })
  await page.reload()
  await expect(page.locator('[data-napplet-slot="home"]')).toHaveAttribute('data-current', 'globe')
  await expect(iframe).toHaveAttribute('src', /projection=globe/)
  await expect(sw.getByRole('button', { name: 'globe' })).toHaveAttribute('aria-pressed', 'true')
  await expectRendered(shell)
  await expect(canvas).toHaveAttribute('data-projection', 'globe', { timeout: 15_000 })
  // the napplet fills the panel's 300 px host
  const host = await page.locator('.napplet-host').boundingBox()
  const frame = await iframe.boundingBox()
  expect(Math.round(host?.height ?? 0)).toBe(300)
  expect(Math.abs((frame?.height ?? 0) - (host?.height ?? 0))).toBeLessThanOrEqual(2)
  expect(errors).toEqual([])
  expect(csp).toEqual([])
})

test('a slot remembered as monitor-map before PR #1024 opens monitor-globe flat', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => localStorage.setItem('nw.slot.v1', JSON.stringify({ home: 'monitor-map' })))
  await page.reload()
  await expect(page.locator('[data-napplet-slot="home"]')).toHaveAttribute('data-current', 'flat')
  await expect(page.locator('[data-napplet-slot="home"] iframe')).toHaveAttribute(
    'src',
    /napplet=monitor-globe&projection=flat/,
  )
})

for (const projection of ['flat', 'globe'] as const) {
  test(`NAP-THEME: monitor-globe (${projection}) follows the page scheme and skin live, with no CSP errors`, async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    const csp = cspViolations(page)
    await page.goto('/')
    await page.evaluate((p) => localStorage.setItem('nw.slot.v1', JSON.stringify({ home: p })), projection)
    await page.reload()
    const shell = page.frameLocator('[data-napplet-slot="home"] iframe')
    await expectRendered(shell)
    const napplet = shell.frameLocator('#frame iframe')
    await expect(napplet.locator('canvas[data-projection]')).toHaveAttribute('data-projection', projection, {
      timeout: 15_000,
    })
    const root = napplet.locator('html')
    const bgOf = () => root.evaluate((el) => (el as HTMLElement).style.getPropertyValue('--bg'))
    const scheme = await page.locator('html').getAttribute('data-scheme')
    const other = scheme === 'light' ? 'dark' : 'light'
    await expect(root).toHaveAttribute('data-scheme', scheme ?? 'dark', { timeout: 15_000 })
    const before = await bgOf()
    // a scheme flip re-themes the running napplet (no reload)
    await page.evaluate((s) => (document.documentElement.dataset.scheme = s), other)
    await expect(root).toHaveAttribute('data-scheme', other)
    await expect.poll(bgOf).not.toBe(before)
    // a skin change re-themes it too (the default skin is refined-graphite): the napplet wears the new skin
    const afterScheme = await bgOf()
    await expect(page.locator('html')).not.toHaveAttribute('data-skin', 'paper')
    await page.evaluate(() => (document.documentElement.dataset.skin = 'paper'))
    await expect.poll(bgOf).not.toBe(afterScheme)
    const fg = await page.evaluate(() => {
      const c = getComputedStyle(document.documentElement).getPropertyValue('--fg').trim()
      const probe = document.body.appendChild(document.createElement('i'))
      probe.style.color = c
      const rgb = getComputedStyle(probe).color.match(/\d+/g)!.slice(0, 3).map(Number)
      probe.remove()
      return `#${rgb.map((n) => n.toString(16).padStart(2, '0')).join('')}`
    })
    await expect
      .poll(() => root.evaluate((el) => (el as HTMLElement).style.getPropertyValue('--fg')))
      .toBe(fg)
    expect(errors).toEqual([])
    expect(csp).toEqual([])
  })
}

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

test('relays map view: the flat monitor-globe relays layer in the mockup panel, drawn from the build snapshot', async ({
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
  await expect(page.locator('[data-napplet-slot="relays-map"] iframe')).toHaveAttribute(
    'src',
    /napplet=monitor-globe&projection=flat/,
  )
  await expect(napplet.locator('canvas[data-projection]')).toHaveAttribute('data-projection', 'flat', {
    timeout: 15_000,
  })
  // the panel look's settings (NAP-CONFIG) reach monitor-globe: the relays layer, no toolbar
  await expect(napplet.locator('#app')).toHaveAttribute('data-layer', 'relays')
  await expect(napplet.getByRole('toolbar')).toBeHidden()
  expect(errors).toEqual([])
  expect(csp).toEqual([])
})

test('relays map follows the table filter: the filtered rows as monitor-globe reach places (NAP-CONFIG)', async ({
  page,
}) => {
  const csp = cspViolations(page)
  await page.goto('/relays/?view=map&q=nos')
  const iframe = page.locator('[data-napplet-slot="relays-map"] iframe')
  await expect(iframe).toHaveAttribute('src', /[?&]look=reach/)
  await expect(iframe).toHaveAttribute('src', /[?&]places=/)
  const napplet = page.frameLocator('[data-napplet-slot="relays-map"] iframe').frameLocator('#frame iframe')
  await expect(napplet.locator('#app')).toHaveAttribute('data-layer', 'reach', { timeout: 15_000 })
  // no filter: back to every placed relay
  await page.goto('/relays/?view=map')
  await expect(iframe).toHaveAttribute('src', /[?&]look=panel/)
  expect(csp).toEqual([])
})

test('the shell refuses unknown napplets', async ({ page }) => {
  await page.goto('/napplets/shell/?napplet=../../evil')
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'refused')
  await expect(page.locator('#refused')).toContainText('unknown napplet')
})
