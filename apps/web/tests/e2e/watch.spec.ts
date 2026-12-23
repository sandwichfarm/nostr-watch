import { expect, test, type Page } from '@playwright/test'
import { newKey, startMockRelay, type MockRelay } from './helpers/mock-relay'
import { fixtureInvoice } from '../fixtures/zap'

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
  await page.goto(`/live/?nw-test-relay=${encodeURIComponent(relay.url)}`)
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
  await page.getByRole('button', { name: 'Network Overview' }).click()
  await expect(watch).toHaveAttribute('data-scene', 'overview')
  await expect(play).toHaveAttribute('aria-label', 'Play')
  await page.locator('#traces').click()
  await expect(watch).toHaveAttribute('data-animation', 'fibre')
  await page.keyboard.press('t')
  await expect(watch).toHaveAttribute('data-animation', 'projectile')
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
  await expect(watch).toHaveAttribute('data-scene', 'init', { timeout: 18000 })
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

test('leaving a scene clears its leftovers, preserves other pending scenes, and keeps replay', async ({
  page,
}) => {
  await openWatch(page)
  const play = page.locator('#play')
  await expect(play).toHaveAttribute('aria-label', 'Pause')
  await play.click()
  await expect(play).toHaveAttribute('aria-label', 'Play')

  const now = Math.floor(Date.now() / 1000)
  const check = (host: string, operator: string) =>
    relay.publish({
      kind: 30166,
      created_at: now,
      tags: [
        ['d', `wss://${host}`],
        ['rtt-open', '42'],
        ['p', operator.repeat(64)],
      ],
    })
  const init = (host: string) =>
    relay.publish({
      kind: 1066,
      created_at: now,
      tags: [
        ['r', `wss://${host}`],
        ['O', 'init'],
      ],
    })

  check('watch-check-a.example', 'a')
  check('watch-check-b.example', 'b')
  // The scene takes five at once, leaving the sixth in its queue.
  for (const id of 'abcdef') init('watch-init-' + id + '.example')
  relay.publish({
    kind: 1066,
    created_at: now,
    tags: [
      ['r', 'wss://watch-update.example'],
      ['C', 'name', 'Before', 'After'],
    ],
  })

  const chapters = page.locator('#chapters button[data-idx]')
  await expect(chapters.nth(0)).toHaveAttribute('data-count', '2')
  await expect(chapters.nth(1)).toHaveAttribute('data-count', '2')
  await expect(chapters.nth(2)).toHaveAttribute('data-count', '6')
  await expect(chapters.nth(3)).toHaveAttribute('data-count', '1')

  await chapters.nth(2).click()
  await expect(page.locator('#focus')).toContainText('watch-init-a.example')
  await expect(chapters.nth(2)).toHaveAttribute('data-count', '1')
  init('watch-init-g.example')
  await expect(chapters.nth(2)).toHaveAttribute('data-count', '2')

  // Leaving init clears its two unplayed relays, but leaves checks and sweep queued.
  await chapters.nth(3).click()
  await expect(page.locator('#focus')).toContainText('watch-update.example')
  await expect(chapters.nth(0)).toHaveAttribute('data-count', '2')
  await expect(chapters.nth(1)).toHaveAttribute('data-count', '2')
  await expect(chapters.nth(2)).toHaveAttribute('data-count', '0')
  await expect(chapters.nth(3)).toHaveAttribute('data-count', '0')

  // The already shown init relay is archived and remains replayable after the flush.
  await chapters.nth(2).click()
  await expect(page.locator('#focus')).toContainText('watch-init-a.example')
  await expect(page.locator('#focus .tag')).toHaveText('Replay')
  await expect(chapters.nth(0)).toHaveAttribute('data-count', '2')
  await expect(chapters.nth(1)).toHaveAttribute('data-count', '2')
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
  await expect(page).toHaveURL(/\/live\/$/)
  await expect(page.locator('#feed')).toHaveText('Snapshot')
  await expect(page.locator('#watch')).toHaveAttribute('data-scene', 'overview')
  const exit = page.getByRole('link', { name: 'Exit Watch mode', exact: true })
  await expect(page.locator('#watch > header')).not.toContainText('Watch mode')
  await expect(exit).toBeVisible()
  await expect(exit).toHaveAttribute('aria-label', 'Exit Watch mode')
  await expect(exit).toHaveText('')
  await expect(page.locator('#sound')).toHaveAttribute('aria-pressed', 'false')
  await page.locator('#sound').click()
  await expect(page.locator('#sound')).toHaveAttribute('aria-pressed', 'true')
  await page.locator('#sound').click()
  await expect(page.locator('#sound')).toHaveAttribute('aria-pressed', 'false')
  await exit.click()
  await expect(page).toHaveURL(/:\d+\/$/)
})

test('zap follows operator and monitor profiles and stays open while Watch advances', async ({
  page,
  context,
}) => {
  test.setTimeout(45_000)
  const metadata = JSON.stringify([['text/plain', 'Watch test invoice']])
  let operator = ''
  await context.route('https://watch-zap.example/**', async (route) => {
    const url = new URL(route.request().url())
    const headers = { 'access-control-allow-origin': '*' }
    if (url.pathname === '/.well-known/lnurlp/operator' || url.pathname === '/.well-known/lnurlp/monitor') {
      await route.fulfill({
        json: {
          tag: 'payRequest',
          callback: 'https://watch-zap.example/invoice',
          minSendable: 1000,
          maxSendable: 10000000,
          metadata,
          ...(url.pathname.endsWith('/operator') && { allowsNostr: true, nostrPubkey: operator }),
        },
        headers,
      })
    } else if (url.pathname === '/invoice') {
      expect(url.searchParams.get('amount')).toBe('100000')
      const request = url.searchParams.get('nostr')
      if (request) expect(JSON.parse(request).tags).toContainEqual(['p', operator])
      const invoice = await fixtureInvoice({ sats: 100, description: request ?? metadata })
      await route.fulfill({ json: { pr: invoice, routes: [] }, headers })
    } else await route.fulfill({ status: 404, headers })
  })
  await openWatch(page)
  await page.locator('#play').click()
  const operatorKey = newKey()
  const now = Math.floor(Date.now() / 1000)
  operator = relay.publish(
    { kind: 0, created_at: now, tags: [], content: JSON.stringify({ lud16: 'operator@watch-zap.example' }) },
    operatorKey,
  ).pubkey
  relay.publish({
    kind: 0,
    created_at: now,
    tags: [],
    content: JSON.stringify({ lud16: 'monitor@watch-zap.example' }),
  })
  relay.publish({
    kind: 30166,
    created_at: now,
    tags: [
      ['d', 'wss://no-zap.example'],
      ['p', 'f'.repeat(64)],
    ],
  })
  relay.publish({
    kind: 30166,
    created_at: now,
    tags: [
      ['d', 'wss://with-zap.example'],
      ['p', operator],
    ],
  })
  const chapters = page.locator('#chapters button[data-idx]')
  await expect(chapters.nth(0)).toHaveAttribute('data-count', '2')
  await chapters.nth(0).click()
  await expect(page.locator('#focus')).toContainText('no-zap.example')
  await expect(page.locator('#zap')).toBeHidden()
  await page.getByRole('button', { name: 'Next operator' }).click()
  await expect(page.locator('#focus')).toContainText('with-zap.example')
  const zap = page.locator('#zap')
  await expect(zap).toBeVisible()
  await expect(zap).toHaveAccessibleName(/Zap /)
  await page.locator('#play').click()
  await zap.click()
  const dialog = page.locator('dialog#zap-dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('operator@watch-zap.example')
  await expect(dialog.getByLabel('Amount in sats')).toHaveValue('100')
  await dialog.getByRole('button', { name: 'Create invoice' }).click()
  await expect(dialog.getByAltText('Lightning invoice QR code')).toBeVisible()
  await expect(dialog).toContainText('Anonymous zap')
  const payment = await dialog.locator('input[readonly]').inputValue()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()
  await page.mouse.click(1, 1)
  await expect(dialog).toBeVisible()
  await expect(page.locator('#watch')).toHaveAttribute('data-scene', 'sweep', { timeout: 20_000 })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('operator@watch-zap.example')
  await expect(dialog.locator('input[readonly]')).toHaveValue(payment)
  await dialog.getByRole('button', { name: 'Close zap dialog' }).click()
  await expect(dialog).toBeHidden()

  await expect(zap).toBeVisible()
  await zap.click()
  await expect(dialog).toContainText('monitor@watch-zap.example')
  await dialog.getByRole('button', { name: 'Create invoice' }).click()
  await expect(dialog.getByAltText('Lightning invoice QR code')).toBeVisible()
  await expect(dialog.locator('a[href^="lightning:"]')).toBeVisible()
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(dialog).toBeHidden()
})

test('the drawer persists playback, locks views and resets both saved zoom levels', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openWatch(page)
  const watch = page.locator('#watch')
  const drawer = page.getByRole('dialog', { name: 'Live preferences' })
  await page.locator('#plus').click()
  await page.getByRole('button', { name: 'Live preferences' }).click()
  const length = drawer.getByRole('slider', { name: 'Scene length' })
  await length.fill('1.5')
  await length.press('ArrowRight')
  await expect(length).toHaveAttribute('aria-valuetext', '1.6×')
  await drawer.getByText('Visuals', { exact: true }).click()
  await drawer.getByLabel('Shortest run', { exact: true }).fill('8')
  await expect(drawer.getByLabel('Longest run', { exact: true })).toHaveValue('8')
  await drawer.getByText('map', { exact: true }).click()
  await drawer.getByText('fibre', { exact: true }).click()
  await expect(watch).toHaveAttribute('data-animation', 'fibre')
  await expect(watch).toHaveAttribute('data-view', 'map')
  await page.keyboard.press('Escape')
  await expect(drawer).toHaveCount(0)
  await page.keyboard.press('1')
  await expect(watch).toHaveAttribute('data-scene', 'checks')
  await expect(watch).toHaveAttribute('data-view', 'map')
  await page.locator('#plus').click()
  await page.reload()
  await expect(watch).toHaveAttribute('data-view', 'map')
  await expect(watch).toHaveAttribute('data-animation', 'fibre')
  await expect(page.locator('#ratio')).toHaveText('1.1×')
  await page.keyboard.press('p')
  await expect(length).toHaveValue('1.6')
  await drawer.getByRole('button', { name: 'Reset defaults' }).click()
  await expect(length).toHaveValue('1')
  await drawer.getByRole('button', { name: 'Done' }).click()
  await expect(drawer).toHaveCount(0)
  await expect(page.locator('#ratio')).toHaveText('1.5×')
  await page.locator('#map').click()
  await expect(page.locator('#ratio')).toHaveText('1.0×')
})

test('one relative age follows the active report and advances while paused', async ({ page }) => {
  const at = Math.floor(Date.now() / 1000)
  await page.clock.setFixedTime((at + 1) * 1000)
  await openWatch(page)
  await page.locator('#play').click()
  const ages = page.locator('#focus time')
  await expect(ages).toHaveCount(0)
  relay.push30166('wss://age-a.example', { open: 24, read: 12, write: 11 }, at - 19)
  relay.push30166('wss://age-b.example', { open: 26, read: 15, write: 9 }, at - 119)
  const sweep = page.locator('#chapters button').nth(1)
  await expect(sweep).toHaveAttribute('data-count', '2')
  await sweep.click()
  await page.locator('#focus .line').filter({ hasText: 'age-a.example' }).click()
  await expect(ages).toHaveCount(1)
  await expect(ages).toHaveText('20 seconds ago')
  await page.clock.setFixedTime((at + 2) * 1000)
  await expect(ages).toHaveText('21 seconds ago')
  await page.clock.setFixedTime((at + 41) * 1000)
  await expect(ages).toHaveText('1 minute ago')
  await page.locator('#focus .line').filter({ hasText: 'age-b.example' }).click()
  await expect(ages).toHaveText('2 minutes ago')
  await page.clock.setFixedTime((at + 3600) * 1000)
  await expect(ages).toHaveText('1 hour ago')
  await page.locator('#overview').click()
  await expect(ages).toHaveCount(0)
})

test('a busy Spotlight plays multiple complete operator turns over one continuous globe', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 })
  await openWatch(page)
  const watch = page.locator('#watch')
  await page.locator('#play').click()
  const viewport = await page.evaluate(() => {
    const rect = (id: string) => document.querySelector(id)!.getBoundingClientRect()
    return [
      rect('#world').top,
      rect('#world').bottom,
      rect('#watch header').top,
      rect('#watch footer').bottom,
      innerHeight,
    ]
  })
  expect(Math.abs(viewport[0]!)).toBeLessThan(2)
  expect(Math.abs(viewport[1]! - viewport[4]!)).toBeLessThan(2)
  expect(Math.abs(viewport[2]!)).toBeLessThan(2)
  expect(Math.abs(viewport[3]! - viewport[4]!)).toBeLessThan(2)
  await page.locator('#preferences').click()
  const drawer = page.getByRole('dialog', { name: 'Live preferences' })
  const done = drawer.getByRole('button', { name: 'Done' })
  await expect(done).toBeInViewport()
  await drawer.getByRole('slider', { name: 'Scene length' }).fill('2')
  await expect(drawer.getByRole('slider', { name: 'Operator and relay speed' })).toHaveValue('1')
  await done.click()
  await expect(drawer).toHaveCount(0)

  const at = Math.floor(Date.now() / 1000)
  for (let i = 0; i < 24; i++) {
    relay.publish({
      kind: 30166,
      created_at: at,
      tags: [
        ['d', `wss://spotlight-${i}.example`],
        ['p', Math.max(1, i).toString(16).padStart(64, 'a')],
        ['rtt-open', '83'],
      ],
    })
  }
  const checks = page.locator('#chapters button').first()
  await expect(checks).toHaveAttribute('data-count', '24')
  await checks.click()
  await expect(page.locator('#focus')).toContainText('spotlight-0.example')
  await expect(checks).toHaveAttribute('data-count', '22')
  await page.locator('#play').click()
  const active = page.locator('#focus .line[aria-pressed=true]')
  await expect(active).toContainText('spotlight-1.example', { timeout: 7500 })
  const progress = () =>
    page.locator('#chapters').evaluate((el) => Number(getComputedStyle(el).getPropertyValue('--progress')))
  const first = await progress()
  await expect(active).toContainText('spotlight-2.example', { timeout: 7500 })
  await expect(watch).toHaveAttribute('data-scene', 'checks')
  await expect(checks).toHaveAttribute('data-count', '21')
  await expect(page.locator('#focus .pager strong')).toHaveText('02')
  expect(await progress()).toBeGreaterThan(first)
})
