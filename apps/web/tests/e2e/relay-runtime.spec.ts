// A relay the build has no page for: looked up live at its own address, "404 · no signal" only when nobody reported it.
import { expect, test, type Page } from '@playwright/test'
import { finalizeEvent, generateSecretKey, type NostrEvent } from 'applesauce-core/helpers'
import { probeFixture } from './helpers/account'
import { mockApi } from './helpers/mock-api'

const HOST = 'unlisted-relay.example'
const PATH = `/relays/wss/${HOST}/`
const HIDDEN = /snapshot|fallback|prerendered|noindex/i

function reported(host = HOST): NostrEvent[] {
  const sk = generateSecretKey()
  const now = Math.floor(Date.now() / 1000)
  const sign = (kind: number, at: number, tags: string[][]) =>
    finalizeEvent({ kind, created_at: at, content: '', tags }, sk)
  return [
    sign(10166, now - 90, [['frequency', '3600']]),
    sign(30166, now - 60, [
      ['d', `wss://${host}/`],
      ['rtt-open', '123'],
      ['N', '1'],
      ['N', '11'],
      ['s', 'git+https://github.com/hoytech/strfry.git'],
    ]),
    ...[5, 4, 3, 2, 1].map((h) =>
      sign(1066, now - h * 3600, [
        ['r', `wss://${host}/`],
        ['rtt-open', String(100 + h)],
      ]),
    ),
  ]
}

/** Every relay socket answers from `events` after `delay` ms. */
async function stubRelays(page: Page, events: NostrEvent[], delay = 0) {
  // This fixture exercises signed monitor reports, including the 404 when none exist.
  // Separate tests cover the full source order and consent for local fallback.
  await page.addInitScript(() =>
    localStorage.setItem(
      'nw.prefs.v1',
      JSON.stringify({ 'sources.enabled': ['nip66'], 'sources.failover': false }),
    ),
  )
  await page.routeWebSocket(/.*/, (ws) => {
    ws.onMessage((raw) => {
      const [type, id, ...filters] = JSON.parse(String(raw)) as [string, string, ...{ kinds?: number[] }[]]
      if (type !== 'REQ') return
      setTimeout(() => {
        for (const e of events)
          if (filters.some((f) => f.kinds?.includes(e.kind))) ws.send(JSON.stringify(['EVENT', id, e]))
        ws.send(JSON.stringify(['EOSE', id]))
      }, delay)
    })
  })
}

/** Records, on every frame, whether the 404 could be seen. */
const watch404 = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as { saw404: boolean }
    w.saw404 = false
    const look = () => {
      if (document.querySelector('.notfound')?.checkVisibility({ visibilityProperty: true })) w.saw404 = true
      requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  })
const saw404 = (page: Page) => page.evaluate(() => (window as unknown as { saw404: boolean }).saw404)

const softNav = (page: Page, href: string) =>
  page.evaluate((to) => {
    const a = document.createElement('a')
    a.href = to
    document.querySelector('main')!.append(a)
    a.click()
  }, href)

async function expectRelay(page: Page) {
  await expect(page.locator('[data-fallback="ok"][data-phase="complete"]')).toBeVisible()
  await expect(page.getByRole('heading', { level: 1 }).filter({ visible: true })).toHaveText(HOST)
  await expect(page.locator('.hero-facts')).toContainText('online')
  await expect(page.locator('.hero-facts')).toContainText('strfry')
  await expect(page.locator('.vitals .tile').first()).toContainText('123')
  await expect(page.locator('.vitals .tile').nth(1)).toContainText('—')
  await expect(page.locator('svg.chart')).not.toHaveClass(/blank/)
  expect(new URL(page.url()).pathname).toBe(PATH)
  expect(await page.locator('main').innerText()).not.toMatch(HIDDEN)
}

test('full load: loading, then the relay, never the 404', async ({ page }) => {
  await watch404(page)
  await stubRelays(page, reported(), 400)
  await page.goto(PATH)
  await expect(page.getByRole('status').filter({ hasText: 'loading relay' })).toBeVisible()
  await expectRelay(page)
  await expect(page).toHaveTitle(new RegExp(HOST.replace('.', '\\.')))
  expect(await saw404(page)).toBe(false)
  // its tabs keep working: the same relay, another section
  await page
    .locator('.relay-fallback')
    .getByRole('link', { name: /^checks/ })
    .first()
    .click()
  await expect(page.locator('[data-relay-tab="checks"] tbody tr[data-monitor]')).toHaveCount(1)
  expect(new URL(page.url()).pathname).toBe(`${PATH}checks/`)
  expect(await saw404(page)).toBe(false)
})

test('an unlisted address uses a single API lookup before considering local probes', async ({ page }) => {
  const { workers } = await probeFixture(page)
  const calls = await mockApi(page, [])
  await watch404(page)
  await page.goto(PATH)
  await expect(page.locator('[data-fallback="ok"][data-phase="complete"]')).toBeVisible()
  await expect(page.locator('.hero-sub')).toContainText('via api')
  await expect(page.locator('.local-action [data-add-relay]')).toHaveCount(1)
  await expect(page.getByRole('dialog', { name: 'Allow local probes?' })).toBeHidden()
  expect(calls).toEqual([`GET /v2/relays/state?relayUrl=${encodeURIComponent('wss://' + HOST)}`])
  expect(workers).toEqual([])
  expect(await saw404(page)).toBe(false)
})

test('a late live overview includes a cached local observation without changing published RTT', async ({
  page,
}) => {
  const { workers } = await probeFixture(page)
  await stubRelays(page, reported(), 250)
  await page.addInitScript((url) => {
    sessionStorage.setItem(
      'nw.local-tests.v1',
      JSON.stringify([{ url, at: Date.now(), outcome: 'online', open: 17, read: 31, events: 89 }]),
    )
  }, `wss://${HOST}`)
  await page.goto(PATH)
  await expectRelay(page)
  await expect(page.locator('.local-action')).toContainText('checked by local tests')
  await expect(page.locator('[data-local-breakdown="open"]')).toContainText('17 ms')
  await expect(page.locator('[data-local-count]')).toHaveText('2')
  await expect(page.locator('[data-local-indicator]')).toBeVisible()
  await expect(page.locator('.local-action [data-add-relay]')).toHaveCount(1)
  await expect(page.getByRole('dialog', { name: 'Allow local probes?' })).toBeHidden()
  expect(workers).toEqual([])
})

test('in-app navigation: the same, also the second time', async ({ page }) => {
  await watch404(page)
  await stubRelays(page, reported(), 200)
  await page.goto('/relays/')
  await softNav(page, PATH)
  await expectRelay(page)
  await page.goBack()
  await page.waitForURL((u) => u.pathname === '/relays/')
  await softNav(page, PATH)
  await expectRelay(page)
  expect(await saw404(page)).toBe(false)
})

test('nobody reported it: loading first, then 404, on a full load and in the app', async ({ page }) => {
  await stubRelays(page, [], 300)
  await page.goto(PATH)
  await expect(page.getByRole('status').filter({ hasText: 'loading relay' })).toBeVisible()
  await expect(page.getByRole('heading', { name: '404 · no signal' })).toBeVisible()
  expect(await page.locator('main').innerText()).not.toMatch(HIDDEN)
  await page.goto('/about/')
  await softNav(page, PATH)
  await expect(page.getByRole('heading', { name: '404 · no signal' })).toBeVisible()
  // and a page that is no relay is a 404 right away
  await page.goto('/about/')
  await softNav(page, '/this-page-does-not-exist/')
  await expect(page.locator('[data-nf="404"] .notfound')).toBeVisible()
  await expect(page.locator('[data-fallback-live]')).toHaveCount(0)
})

test('/relays/_/?url= becomes the relay’s own address', async ({ page }) => {
  await stubRelays(page, reported())
  await page.goto(`/relays/_/?url=${encodeURIComponent(`wss://${HOST}`)}`)
  await expectRelay(page)
})

test('a listed relay without history gets it live, and draws a line only from readings over time', async ({
  page,
}) => {
  const host = 'essayist.decentnewsroom.com'
  await stubRelays(page, reported(host))
  await page.goto(`/relays/wss/${host}/`)
  await expect(page.locator('[data-history-part][data-history="live"]')).toHaveCount(3)
  await expect(page.locator('svg.chart')).not.toHaveClass(/blank/)
  await expect(page.locator('.vitals .tile').nth(3)).toContainText('%')
  await expect(page.locator('.vitals .tile').first().locator('svg.spark')).toHaveCount(1)
  await expect(page.locator('.vitals .tile').nth(1).locator('svg.spark')).toHaveCount(0)
  const heights = await page
    .locator('.vitals > .tile')
    .evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)))
  expect(new Set(heights).size).toBe(1)
})

test('a listed relay nobody has history for keeps its page, without a line', async ({ page }) => {
  await stubRelays(page, [])
  await page.goto('/relays/wss/essayist.decentnewsroom.com/')
  await expect(page.locator('[data-history-part][data-history="none"]')).toHaveCount(3)
  await expect(page.locator('.vitals svg.spark')).toHaveCount(0)
  await expect(page.locator('svg.chart')).toHaveClass(/blank/)
})
