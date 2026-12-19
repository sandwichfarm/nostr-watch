import { expect, test, type Page } from '@playwright/test'
import { mockApi } from './helpers/mock-api'
import { startMockRelay, type MockRelay } from './helpers/mock-relay'

// Optimistic retrieval, graceful degradation (architecture/failover.md): the API first, then CVM, then NIP-66. While
// the API answers, NIP-66 is not what serves; when the API answers 402 and CVM is unreachable, the page falls through
// to NIP-66, says why, and never pays. Needs the test build (?nw-test-relay points the live layer at a mock). The
// real API and CVM relays are unreachable in every spec (playwright.config.ts); these tests route their own.

let relay: MockRelay
test.beforeEach(async () => {
  relay = await startMockRelay()
})
test.afterEach(async () => {
  await relay.close()
})

const firstRow = (page: Page) => page.locator('[data-relays-island] tbody tr[data-key]').first()

test('by default the api serves and nip-66 is third: every page read, no degradation note', async ({
  page,
}) => {
  const calls = await mockApi(
    page,
    Array.from({ length: 450 }, (_, i) => `wss://r${i}.example`),
  )
  await page.goto(`/relays/?nw-test-relay=${encodeURIComponent(relay.url)}`)
  await expect(firstRow(page)).toBeVisible()
  const served = () =>
    page.evaluate(() =>
      (JSON.parse(sessionStorage.getItem('nw.health.v1') ?? '{}').log ?? []).map(
        (e: { src: string; kind: string; msg: string }) => `${e.src} ${e.kind} ${e.msg}`,
      ),
    )
  await expect.poll(served).toContain('rest ok 450 relays')
  expect(calls.filter((c) => c.startsWith('GET')).sort()).toEqual([
    'GET /v2/relays/detailed?limit=200&offset=0',
    'GET /v2/relays/detailed?limit=200&offset=200',
    'GET /v2/relays/detailed?limit=200&offset=400',
  ])
  await expect(page.locator('.src-seg .src-name')).toHaveText('via api')
  await expect(page.locator('[data-state-source]')).toHaveCount(0)
})

test('api 402 and cvm unreachable: the relays page renders from nip-66 and says so', async ({ page }) => {
  const api: { url: string; headers: Record<string, string> }[] = []
  await page.route('https://api.nostr.watch/**', (r) => {
    api.push({ url: r.request().url(), headers: r.request().headers() })
    return r.fulfill({
      status: 402,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: '{"error":"payment required"}',
    })
  })
  await page.goto(`/relays/?nw-test-relay=${encodeURIComponent(relay.url)}`)
  const note = page.locator('[data-state-source]')
  await expect(note).toHaveAttribute('data-state-source', 'nip66', { timeout: 20_000 })
  await expect(note).toHaveText(/^current state via nip-66 · api: payment required · cvm: /)
  // the table is intact: rows from the snapshot, judged by nip-66
  await expect(firstRow(page)).toBeVisible()
  await expect(page.locator('.src-seg .src-name')).toHaveText('via nip-66')
  await expect(page.locator('.src-seg .dot[data-src="rest"]')).toHaveClass(/down/)
  // never pays: a single plain request, no payment or authorization headers
  expect(api).toHaveLength(1)
  expect(Object.keys(api[0]!.headers).join(' ')).not.toMatch(/authorization|l402|cashu|x-payment/i)
})

test('nip-66 moved first by the visitor: the api is never contacted', async ({ page }) => {
  const calls = await mockApi(page, ['wss://r0.example'])
  await page.addInitScript(() =>
    localStorage.setItem('nw.prefs.v1', JSON.stringify({ 'sources.order': ['nip66', 'rest', 'cvm'] })),
  )
  await page.goto(`/relays/?nw-test-relay=${encodeURIComponent(relay.url)}`)
  await expect(firstRow(page)).toBeVisible()
  await relay.subscribed(30166)
  await expect(page.locator('.src-seg .src-name')).toHaveText('via nip-66')
  await page.waitForTimeout(500)
  await expect(page.locator('[data-state-source]')).toHaveCount(0)
  expect(calls).toEqual([])
})

test('the freshness multiplier: stepped in preferences, persisted, explained when nip-66 is off', async ({
  page,
}) => {
  await page.goto('/preferences/')
  const row = page.locator('.pref[data-pref="nip66.freshness"]')
  await expect(row.locator('[data-freshness-value]')).toHaveText('1.10×')
  await row.getByRole('button', { name: 'more late' }).click()
  await row.getByRole('button', { name: 'more late' }).click()
  await expect(row.locator('[data-freshness-value]')).toHaveText('1.20×')
  await page.reload()
  await expect(row.locator('[data-freshness-value]')).toHaveText('1.20×')
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('nw.prefs.v1')!)['nip66.freshness'])).toBe(
    1.2,
  )
  await page.locator('[data-pref="sources.order"] [role="switch"][aria-label="enable nip-66"]').click()
  await expect(row.locator('[data-freshness-note]')).toContainText('inactive')
})
