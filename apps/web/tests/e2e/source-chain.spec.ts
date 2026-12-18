import { expect, test } from '@playwright/test'
import { startMockRelay, type MockRelay } from './helpers/mock-relay'

// Optimistic retrieval, graceful degradation (architecture/failover.md): with the API first in the visitor's order,
// an API that answers 402 and a CVM with no transport fall through to NIP-66. The page renders, says why, and never
// pays (one plain GET, no payment headers). Needs the test build (?nw-test-relay points the live layer at a mock).

let relay: MockRelay
test.beforeEach(async () => {
  relay = await startMockRelay()
})
test.afterEach(async () => {
  await relay.close()
})

test('api 402 and cvm unavailable: the relays page renders from nip-66 and says so', async ({ page }) => {
  const api: { url: string; headers: Record<string, string> }[] = []
  await page.route('https://api.nostr.watch/**', (r) => {
    api.push({ url: r.request().url(), headers: r.request().headers() })
    return r.fulfill({ status: 402, contentType: 'application/json', body: '{"error":"payment required"}' })
  })
  await page.addInitScript(() =>
    localStorage.setItem('nw.prefs.v1', JSON.stringify({ 'sources.order': ['rest', 'cvm', 'nip66'] })),
  )
  await page.goto(`/relays/?nw-test-relay=${encodeURIComponent(relay.url)}`)
  const note = page.locator('[data-state-source]')
  await expect(note).toHaveAttribute('data-state-source', 'nip66')
  await expect(note).toHaveText(
    'current state via nip-66 · api: payment required · cvm: no transport in this build',
  )
  // the table is intact: rows from the snapshot, judged by nip-66
  await expect(page.locator('[data-relays-island] tbody tr[data-key]').first()).toBeVisible()
  await expect(page.locator('.src-seg .src-name')).toHaveText('via nip-66')
  await expect(page.locator('.src-seg .dot[data-src="rest"]')).toHaveClass(/down/)
  // never pays: a single plain request, no payment or authorization headers
  expect(api).toHaveLength(1)
  expect(Object.keys(api[0]!.headers).join(' ')).not.toMatch(/authorization|l402|cashu|x-payment/i)
})

test('the default order (nip-66 first) never contacts the api, and shows no degradation note', async ({
  page,
}) => {
  let hits = 0
  await page.route('https://api.nostr.watch/**', (r) => (hits++, r.fulfill({ status: 402 })))
  await page.goto(`/relays/?nw-test-relay=${encodeURIComponent(relay.url)}`)
  await expect(page.locator('[data-relays-island] tbody tr[data-key]').first()).toBeVisible()
  await relay.subscribed(30166)
  await page.waitForTimeout(500)
  await expect(page.locator('[data-state-source]')).toHaveCount(0)
  expect(hits).toBe(0)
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
