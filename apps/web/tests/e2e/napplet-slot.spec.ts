import { readFileSync } from 'node:fs'
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { startMockRelay, type MockRelay } from './helpers/mock-relay'

// The relays map redraws when live reports change its rows, so its specs read a silent loopback relay, not the network.
let relay: MockRelay
test.beforeAll(async () => {
  relay = await startMockRelay()
})
test.afterAll(async () => {
  await relay.close()
})
const mapUrl = (query: string) => `/relays/?${query}&nw-test-relay=${encodeURIComponent(relay.url)}`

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

test('home monitors slot hosts monitor-globe in a sandboxed frame; its own selector switches flat and globe', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const csp = cspViolations(page)
  await page.goto('/')
  const iframe = page.locator('[data-napplet-slot="home"] iframe')
  // monitor-map is deprecated (PR #1024): monitor-globe starts flat (NAP-CONFIG projection)
  await expect(iframe).toHaveAttribute('src', /[?&]napplet=monitor-globe&projection=flat/)
  // no web-side map/globe switch: the napplet's toolbar is the only one
  await expect(page.locator('#home-napplet-switch, .slot-switch [role="tab"]')).toHaveCount(0)
  const shell = page.frameLocator('[data-napplet-slot="home"] iframe')
  await expectRendered(shell)
  await expect(shell.locator('#frame iframe')).toHaveAttribute('sandbox', 'allow-scripts')
  const napplet = shell.frameLocator('#frame iframe')
  const canvas = napplet.locator('canvas[data-projection]')
  await expect(canvas).toHaveAttribute('data-projection', 'flat', { timeout: 15_000 })
  // and shows each monitor in turn (NAP-CONFIG mode)
  await expect(napplet.locator('#app')).toHaveAttribute('data-mode', 'cycle')
  // and its reports travel along the fibre network (NAP-CONFIG animation)
  await expect(async () => {
    await napplet.getByTestId('gear').click()
    await expect(napplet.locator('[data-param="animation"]')).toHaveValue('fibre', { timeout: 2_000 })
  }).toPass({ timeout: 15_000 })
  await napplet.getByTestId('gear').click()
  // a click in the frame's first moments can miss the nested frames (the button never hears it), so click until it takes
  await expect(async () => {
    await napplet.getByTestId('projections').getByText('3D').click()
    await expect(canvas).toHaveAttribute('data-projection', 'globe', { timeout: 2_000 })
  }).toPass({ timeout: 15_000 })
  await napplet.getByTestId('projections').getByText('flat').click()
  await expect(canvas).toHaveAttribute('data-projection', 'flat', { timeout: 15_000 })
  // its list of relays starts closed here (NAP-CONFIG relays-list); its own button opens it
  const list = napplet.getByTestId('list-toggle')
  await expect(list).toHaveAttribute('aria-pressed', 'false')
  await list.click()
  await expect(list).toHaveAttribute('aria-pressed', 'true')
  // the napplet fills the panel's 300 px host
  const host = await page.locator('.napplet-host').boundingBox()
  const frame = await iframe.boundingBox()
  expect(Math.round(host?.height ?? 0)).toBe(300)
  expect(Math.abs((frame?.height ?? 0) - (host?.height ?? 0))).toBeLessThanOrEqual(2)
  expect(errors).toEqual([])
  expect(csp).toEqual([])
})

for (const projection of ['flat', 'globe'] as const) {
  test(`NAP-THEME: monitor-globe (${projection}) follows the page scheme and skin live, with no CSP errors`, async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    const csp = cspViolations(page)
    await page.goto('/')
    const shell = page.frameLocator('[data-napplet-slot="home"] iframe')
    await expectRendered(shell)
    const napplet = shell.frameLocator('#frame iframe')
    // the napplet is up (its first NAP-CONFIG push says flat) before its own selector is used
    await expect(napplet.locator('canvas[data-projection]')).toHaveAttribute('data-projection', 'flat', {
      timeout: 15_000,
    })
    if (projection === 'globe')
      await expect(async () => {
        await napplet.getByTestId('projections').getByText('3D').click()
        await expect(napplet.locator('canvas[data-projection]')).toHaveAttribute('data-projection', 'globe', {
          timeout: 2_000,
        })
      }).toPass({ timeout: 15_000 })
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
    // a skin change re-themes it too (the default skin is refined-graphite)
    const afterScheme = await bgOf()
    await expect(page.locator('html')).not.toHaveAttribute('data-skin', 'paper')
    await page.evaluate(() => (document.documentElement.dataset.skin = 'paper'))
    await expect.poll(bgOf).not.toBe(afterScheme)
    // still the same projection: re-theming doesn't restart the napplet
    await expect(napplet.locator('canvas[data-projection]')).toHaveAttribute('data-projection', projection)
    expect(errors).toEqual([])
    expect(csp).toEqual([])
  })
}

test('NAP-INTENT: opening a relay in the home map opens its page on this site', async ({ page }) => {
  await page.goto('/')
  const napplet = page.frameLocator('[data-napplet-slot="home"] iframe').frameLocator('#frame iframe')
  await expect(napplet.locator('canvas[data-projection]')).toBeVisible({ timeout: 15_000 })
  const list = napplet.getByTestId('list-toggle')
  await expect(async () => {
    if ((await list.getAttribute('aria-pressed')) !== 'true') await list.click()
    await expect(list).toHaveAttribute('aria-pressed', 'true', { timeout: 1_000 })
  }).toPass({ timeout: 15_000 })
  // one monitor, so the list keeps its rows while one is clicked
  await napplet.getByTestId('modes').getByText('one', { exact: true }).click()
  const relayLink = napplet.locator('.side-row [data-link="relay"]').first()
  const url = (await relayLink.getAttribute('title'))!
  expect(url).toMatch(/^wss?:\/\//)
  await relayLink.click()
  const { protocol, host, pathname } = new URL(url)
  const path = `/relays/${protocol.slice(0, -1)}/${host}${pathname.replace(/\/$/, '')}/`
  await expect.poll(() => new URL(page.url()).pathname, { timeout: 15_000 }).toBe(path)
  await expect(page.locator('h1')).toContainText(host)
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

test('relays map view: the flat monitor-globe relays layer in the mockup panel, drawn from the build snapshot', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const csp = cspViolations(page)
  await page.goto(mapUrl('view=map'))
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
  // the panel look's settings (NAP-CONFIG) reach monitor-globe: the relays layer, with its own flat/globe selector
  await expect(napplet.locator('#app')).toHaveAttribute('data-layer', 'relays')
  await expect(napplet.getByTestId('projections')).toBeVisible()
  // an old ?view=globe link opens the one map view
  await page.goto(mapUrl('view=globe'))
  await expect(page.locator('[data-napplet-slot="relays-map"] iframe')).toBeVisible()
  expect(errors).toEqual([])
  expect(csp).toEqual([])
})

test('relays map follows the table filter: the filtered rows as monitor-globe reach places (NAP-CONFIG)', async ({
  page,
}) => {
  const csp = cspViolations(page)
  await page.goto(mapUrl('view=map&q=nos'))
  const iframe = page.locator('[data-napplet-slot="relays-map"] iframe')
  await expect(iframe).toHaveAttribute('src', /[?&]look=reach/)
  await expect(iframe).toHaveAttribute('src', /#places=/)
  const napplet = page.frameLocator('[data-napplet-slot="relays-map"] iframe').frameLocator('#frame iframe')
  await expect(napplet.locator('#app')).toHaveAttribute('data-layer', 'reach', { timeout: 15_000 })
  // another filter, in the page: only the places change, and the napplet starts again with them
  const shell = page.frameLocator('[data-napplet-slot="relays-map"] iframe').locator('html')
  await shell.evaluate((el) => (el.dataset.before = 'yes'))
  const was = await iframe.getAttribute('src')
  await page.getByRole('searchbox', { name: 'search relays' }).fill('relay')
  await expect(iframe).not.toHaveAttribute('src', was!)
  await expect(shell).not.toHaveAttribute('data-before', 'yes')
  await expect(napplet.locator('#app')).toHaveAttribute('data-layer', 'reach', { timeout: 15_000 })
  // no filter: back to every placed relay
  await page.goto(mapUrl('view=map'))
  await expect(iframe).toHaveAttribute('src', /[?&]look=panel/)
  expect(csp).toEqual([])
})

test('the shell refuses unknown napplets', async ({ page }) => {
  await page.goto('/napplets/shell/?napplet=../../evil')
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'refused')
  await expect(page.locator('#refused')).toContainText('unknown napplet')
})

test('NAP-COMMON: a monitor is named from its kind 0 on the shell’s relays, and an unknown one stays an npub', async ({
  page,
}) => {
  const csp = cspViolations(page)
  // real kind 0s, signed by the fleet's monitors
  const profiles = JSON.parse(readFileSync('tests/e2e/fixtures/monitor-profiles.json', 'utf8')) as {
    pubkey: string
    content: string
  }[]
  const relay = await startMockRelay()
  profiles.forEach((e) => relay.store(e as never))
  try {
    await page.goto(`/?nw-test-relay=${encodeURIComponent(relay.url)}`)
    const napplet = page.frameLocator('[data-napplet-slot="home"] iframe').frameLocator('#frame iframe')
    // the picker lists every monitor on the map
    await expect(napplet.getByTestId('selected')).toHaveAttribute('data-monitor', /^[0-9a-f]{64}$/, {
      timeout: 15_000,
    })
    await expect(async () => {
      await napplet.getByTestId('selected').click()
      await expect(napplet.getByTestId('picker')).toBeVisible({ timeout: 1_000 })
    }).toPass({ timeout: 15_000 })
    const who = (hex: string) => napplet.getByTestId('picker').locator(`[data-who="${hex}"] .who-name`)
    for (const e of profiles)
      await expect(who(e.pubkey)).toHaveText(JSON.parse(e.content).name, { timeout: 15_000 })
    // the Seoul monitor has no kind 0 on this relay
    await expect(who('9bac3d58ef5a34c7c4a9b05b07c98e4afc56655542387b4d36c9d270f898592e')).toHaveText(/^npub1/)
  } finally {
    await relay.close()
  }
  expect(csp).toEqual([])
})

test('the shell follows the visitor’s NIP-66 switch and never writes their preferences', async ({ page }) => {
  const relay = await startMockRelay()
  let asked = false
  void relay.subscribed(0, 60_000).then(
    () => (asked = true),
    () => {},
  )
  try {
    const stored = JSON.stringify({ 'sources.enabled': ['rest'] })
    await page.goto('/about/')
    await page.evaluate((v) => localStorage.setItem('nw.prefs.v1', v), stored)
    const test = `nw-test-relay=${encodeURIComponent(relay.url)}`
    await page.goto(`/napplets/shell/?napplet=monitor-globe&projection=flat&scheme=light&${test}`)
    const napplet = page.frameLocator('#frame iframe')
    await expect(napplet.getByTestId('selected')).toHaveText(/npub1/, { timeout: 15_000 })
    expect(await page.evaluate(() => localStorage.getItem('nw.prefs.v1'))).toBe(stored)
    expect(asked).toBe(false)
    // switched on again (the default): the same document asks the relay
    await page.evaluate(() => localStorage.removeItem('nw.prefs.v1'))
    await page.reload()
    await expect.poll(() => asked, { timeout: 15_000 }).toBe(true)
    expect(await page.evaluate(() => localStorage.getItem('nw.prefs.v1'))).toBeNull()
  } finally {
    await relay.close()
  }
})
