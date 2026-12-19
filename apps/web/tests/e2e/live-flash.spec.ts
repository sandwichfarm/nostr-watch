import { expect, test, type Page } from '@playwright/test'
import { startMockRelay, type MockRelay } from './helpers/mock-relay'

// M8.1 + #13 on the built site: a mock NIP-66 relay pushes kind-30166 reports to the relay checks tab.
// Needs a test build (PUBLIC_NW_TEST_OVERRIDES=1) so ?nw-test-relay is honoured; production refuses it
// (tests/dist/test-overrides.test.ts). The test build's CSP adds ws://127.0.0.1:* (and only that) so the page
// reaches the loopback mock relay under its real policy; production CSP has no loopback source (tests/dist/csp).

const PAGE = '/relays/wss/2-25-5-92.sslip.io/checks/'
let relay: MockRelay
test.beforeEach(async () => {
  relay = await startMockRelay()
})
test.afterEach(async () => {
  await relay.close()
})

const order = (page: Page) =>
  page.$$eval('[data-checks-island] tbody tr[data-monitor]', (trs) =>
    trs.map((t) => (t as HTMLElement).dataset.monitor),
  )
const now = () => Math.floor(Date.now() / 1000)

test('a pushed 30166 flashes the row (violet, 1 s ease-out) and only the changed fields, without re-sorting', async ({
  page,
}) => {
  // The checks and the local fallback decision must use the same NIP-66 provider.
  await page.addInitScript(() => {
    if (window === window.top)
      localStorage.setItem('nw.prefs.v1', JSON.stringify({ 'sources.enabled': ['nip66'] }))
  })
  const external: string[] = []
  await page.routeWebSocket(/^wss:/, (socket) => {
    external.push(socket.url())
    socket.close()
  })
  await page.goto(`${PAGE}?motion=full&nw-test-relay=${encodeURIComponent(relay.url)}`)
  const island = page.locator('[data-checks-island][data-checks-live="on"]')
  await expect(island).toBeVisible()
  const target = (await island.getAttribute('data-relay'))!
  // the island's own readiness signal (live subscription open on the mounted instance), then the relay-side REQ
  await expect(island).toHaveAttribute('data-checks-ready', 'on')
  await relay.subscribed(30166)

  // sort by open RTT (ascending)
  await island.getByRole('button', { name: 'open', exact: true }).click()
  await expect(island.locator('th[aria-sort="ascending"]')).toHaveText('open')

  // 1st report from a new monitor: slowest open, so it sorts last
  const t0 = now()
  const first = relay.push30166(target, { open: 90_000, read: 40, write: 50 }, t0)
  const row = island.locator(`tr[data-monitor="${first.pubkey}"]`)
  await expect(row).toHaveClass(/animate-flash/)
  await expect(row).not.toHaveClass(/animate-flash/, { timeout: 3000 })
  await expect.poll(async () => (await order(page)).at(-1)).toBe(first.pubkey)

  // 2nd report: open becomes the fastest; only open and at change
  relay.push30166(target, { open: 1, read: 40, write: 50 }, t0 + 1)
  await expect(row).toHaveClass(/animate-flash/)
  const flash = await row.evaluate((tr) => {
    const cs = getComputedStyle(tr)
    tr.getAnimations().forEach((x) => (x.currentTime = 50)) // the peak, whatever frame this runs in
    const cell = (k: string) => tr.querySelector(`[data-col="${k}"]`)!.className
    let keyframe = ''
    for (const sheet of Array.from(document.styleSheets))
      for (const r of Array.from(sheet.cssRules))
        if (r instanceof CSSKeyframesRule && r.name === cs.animationName) keyframe = r.cssText
    return {
      name: cs.animationName,
      duration: cs.animationDuration,
      ease: cs.animationTimingFunction,
      keyframe,
      painted: getComputedStyle((tr as HTMLTableRowElement).cells[0]!).backgroundImage, // the sticky cell paints it too
      open: cell('open'),
      read: cell('read'),
      write: cell('write'),
      at: cell('at'),
    }
  })
  expect(flash.name).toBe('flash')
  expect(flash.duration).toBe('1s')
  expect(flash.ease).toBe('ease-out')
  expect(flash.keyframe).toMatch(/--flash-bg: ?rgb\(var\(--flash-violet\) ?\/ ?0?\.05\)/)
  expect(flash.painted).toContain('238, 130, 238')
  expect(flash.open).toContain('changed')
  expect(flash.at).toContain('changed')
  expect(flash.read).not.toContain('changed')
  expect(flash.write).not.toContain('changed')
  await expect(row.locator('[data-col="open"]')).toHaveText('1')

  // while it flashes, the row holds its place (still last, although it now sorts first)
  expect((await order(page)).at(-1)).toBe(first.pubkey)
  // once the flash ends, the sort applies
  await expect.poll(async () => (await order(page))[0], { timeout: 3000 }).toBe(first.pubkey)
  expect(external).toEqual([])
  await expect(page.getByRole('dialog', { name: 'Allow local probes?' })).toHaveCount(0)
  await expect(row).not.toHaveClass(/animate-flash/)
})

test('the live relay override is refused for non-loopback relays', async ({ page }) => {
  // falls back to the configured wss NIP-66 relays: the injected host is never contacted
  const asked: string[] = []
  page.on('websocket', (ws) => asked.push(ws.url()))
  await page.goto(`${PAGE}?nw-test-relay=${encodeURIComponent('wss://evil.example')}`)
  await expect(page.locator('[data-checks-island][data-checks-live="on"]')).toBeVisible()
  await page.waitForTimeout(500)
  expect(asked.filter((u) => u.includes('evil.example'))).toEqual([])
})
