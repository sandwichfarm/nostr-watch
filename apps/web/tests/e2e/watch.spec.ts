import { expect, test, type Page } from '@playwright/test'
import { newKey, startMockRelay, type MockRelay } from './helpers/mock-relay'

// The test build permits this loopback relay through ?nw-test-relay and its CSP.
let relay: MockRelay

test.beforeEach(async () => {
  relay = await startMockRelay()
})
test.afterEach(async () => {
  await relay.close()
})

async function openWatch(page: Page) {
  // Use the mock monitor's real signing key as the selected author: the Watch receiver
  // validates authors itself, independently of the relay's subscription filter.
  const monitor = relay.publish({ kind: 1, tags: [], created_at: Math.floor(Date.now() / 1000) }).pubkey
  await page.addInitScript((author) => {
    localStorage.setItem(
      'nw.prefs.v1',
      JSON.stringify({ 'sources.enabled': ['nip66'], 'monitors.selected': [author], 'table.live': true }),
    )
  }, monitor)
  await page.routeWebSocket(/^wss:/, (socket) => socket.close())
  await page.goto(`/watch/?nw-test-relay=${encodeURIComponent(relay.url)}`)
  await expect(page.locator('#watch')).toBeVisible()
  await relay.subscribed(30166)
}

test('idle overview allows an empty scene to be inspected and plays a pushed check', async ({ page }) => {
  await openWatch(page)
  const watch = page.locator('#watch')
  const chapters = page.locator('#chapters button[data-idx]')
  const play = page.locator('#play')
  await expect(watch).toHaveAttribute('data-scene', 'overview')
  await expect(chapters).toHaveCount(5)
  await expect(page.locator('#focus')).not.toBeEmpty()
  await expect(chapters.nth(2)).toHaveAttribute('data-state', 'empty')

  // Stop autoplay before injecting the report, keeping its badge available to inspect.
  await expect(play).toHaveAttribute('aria-label', 'Pause')
  await play.click()
  await expect(play).toHaveAttribute('aria-label', 'Play')
  await chapters.nth(2).click()
  await expect(watch).toHaveAttribute('data-scene', 'init')
  await expect(page.locator('#focus')).not.toBeEmpty()

  relay.push30166('wss://watch-e2e.example', { open: 42, read: 20, write: 25 }, Math.floor(Date.now() / 1000))
  const checks = chapters.nth(0)
  await expect(checks).toHaveAttribute('data-state', 'pending')
  await expect(checks.locator('.badge')).toContainText('1')
  await checks.click()
  await expect(watch).toHaveAttribute('data-scene', 'checks')
  await expect(checks).toHaveAttribute('data-state', 'current')
  await expect(page.locator('#focus')).toContainText('watch-e2e.example')
})

test('zoom is retained per view across map and globe and after reload', async ({ page }) => {
  await openWatch(page)
  const ratio = page.locator('#ratio')
  const before = await ratio.innerText()
  await page.locator('#plus').click()
  await expect(ratio).not.toHaveText(before)
  const globeZoom = await ratio.innerText()
  await page.locator('#map').click()
  await page.locator('#plus').click()
  const mapZoom = await ratio.innerText()
  await page.locator('#globe').click()
  await expect(ratio).toHaveText(globeZoom)
  await page.locator('#map').click()
  await expect(ratio).toHaveText(mapZoom)
  await page.locator('#globe').click()
  await page.reload()
  await expect(page.locator('#watch')).toBeVisible()
  await expect(ratio).toHaveText(globeZoom)
  await page.locator('#map').click()
  await expect(ratio).toHaveText(mapZoom)
})

test('new relays streak across the current view, then take separate satellite pins', async ({ page }) => {
  await openWatch(page)
  const watch = page.locator('#watch')
  const chapters = page.locator('#chapters button')
  await page.locator('#map').click()
  const arrival = (url: string, key?: Uint8Array) =>
    relay.publish(
      {
        kind: 1066,
        created_at: Math.floor(Date.now() / 1000),
        tags: [
          ['r', url],
          ['O', 'init'],
        ],
      },
      key,
    )
  arrival('ws://excluded.onion', newKey())
  arrival('ws://first.onion')
  arrival('ws://other.onion')
  await expect(page.locator('#stars i').first()).toBeVisible()
  await expect(page.locator('#stars')).toHaveText('')
  await expect(chapters.nth(2)).toHaveAttribute('data-count', '2')
  await expect(watch).toHaveAttribute('data-scene', 'init', { timeout: 10000 })
  await expect(page.locator('#focus')).not.toContainText('excluded')
  await expect(page.locator('#position')).toHaveText(/SAT 0[123]/)
  await page.locator('#play').click()
  const first = (await page.locator('#position').innerText()).slice(0, 6)
  await page.locator('[data-row="1"]').click()
  await expect(page.locator('#position')).not.toContainText(first)
  await expect(page.locator('#position')).toContainText(/Tor/i)
  await expect(watch).toHaveAttribute('data-orbit', 'true')
  await expect(chapters.nth(2)).toHaveAttribute('data-count', '0')
  await page.locator('#map').click()
  await expect(watch).toHaveAttribute('data-view', 'map')
  await expect(page.locator('#position')).toContainText(/Tor/i)
})

test('verified changes and aggregate version discoveries are distinct scenes', async ({ page }) => {
  await openWatch(page)
  await page.locator('#play').click()
  const url = 'wss://watch-version.example'
  const now = Math.floor(Date.now() / 1000)
  relay.publish({
    kind: 30166,
    created_at: now,
    tags: [
      ['d', url],
      ['s', 'https://github.com/hoytech/strfry'],
      ['l', '99.1.0', 'nip11.version'],
      ['g', 'u2bz1m5'],
    ],
  })
  relay.publish({
    kind: 1066,
    created_at: now + 1,
    tags: [
      ['r', url],
      ['C', 'name', 'Before', 'After'],
    ],
  })
  const chapters = page.locator('#chapters button')
  await expect(chapters.nth(3)).toHaveAttribute('data-count', '1')
  await expect(chapters.nth(4)).toHaveAttribute('data-count', '1')
  await chapters.nth(3).click()
  await expect(page.locator('#leaders .flyout')).toContainText('Before')
  await expect(page.locator('#leaders .flyout')).toContainText('After')
  await chapters.nth(4).click()
  await expect(page.locator('#focus h1')).toHaveText('strfry')
  await expect(page.locator('.release')).toHaveText('99.1.0')
  await expect(chapters.nth(4)).toHaveAttribute('data-count', '0')
})

test('the header TV opens Watch on a phone with audio off and honors the live preference', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.addInitScript(() => localStorage.setItem('nw.prefs.v1', JSON.stringify({ 'table.live': false })))
  await page.goto('/')
  const tv = page.getByRole('link', { name: 'Watch mode', exact: true })
  await expect(tv).toBeInViewport()
  await tv.click()
  await expect(page).toHaveURL(/\/watch\/$/)
  await expect(page.locator('#feed')).toHaveText('Snapshot')
  await expect(page.locator('#watch')).toHaveAttribute('data-scene', 'overview')
  await expect(page.locator('#sound')).toHaveAttribute('aria-pressed', 'false')
  await page.locator('#sound').click()
  await expect(page.locator('#sound')).toHaveAttribute('aria-pressed', 'true')
  await page.locator('#sound').click()
  await expect(page.locator('#sound')).toHaveAttribute('aria-pressed', 'false')
  await page.getByRole('link', { name: 'Exit Watch mode' }).click()
  await expect(page).toHaveURL(/:\d+\/$/)
})
