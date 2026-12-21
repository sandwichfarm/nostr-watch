import { expect, test } from '@playwright/test'

// Served by scripts/static-server.mjs (plain files, no Astro): proves dist/ works on any static host.
test.describe('plain static host', () => {
  test('home renders without JavaScript', async ({ browser }) => {
    const ctx = await browser.newContext({
      javaScriptEnabled: false,
      baseURL: `http://127.0.0.1:${process.env.E2E_STATIC_PORT ?? 4322}`,
    })
    const page = await ctx.newPage()
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('nostr.watch · live nostr relay status')
    await ctx.close()
  })

  test('sitemap is a static file', async ({ request }) => {
    const res = await request.get('/sitemap.xml')
    expect(res.status()).toBe(200)
    expect(res.headers()['content-type']).toContain('xml')
  })
})

test.describe('pages without JavaScript', () => {
  test('relays table, relay tabs and sections are readable', async ({ browser }) => {
    const ctx = await browser.newContext({
      javaScriptEnabled: false,
      baseURL: `http://127.0.0.1:${process.env.E2E_STATIC_PORT ?? 4322}`,
    })
    const page = await ctx.newPage()
    await page.goto('/relays/')
    const rows = page.locator('tr[data-relay]')
    expect(await rows.count()).toBeGreaterThan(50)
    const href = await rows.first().locator('a').getAttribute('href')
    for (const sub of ['', 'checks/', 'info/', 'audit/', 'geo/']) {
      await page.goto(`${href}${sub}`)
      await expect(page.locator('.relay-url')).toBeVisible()
    }
    for (const p of ['/monitors/', '/operators/', '/software/', '/about/']) {
      await page.goto(p)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    }
    await ctx.close()
  })
})

test.describe('404 handling with JavaScript', () => {
  test('old note links go to njump only when valid', async ({ page }) => {
    const hex = 'a'.repeat(64)
    await page.route('https://njump.me/**', (r) => r.fulfill({ status: 200, body: 'njump' }))
    await page.goto(`/note/${hex}/`)
    await page.waitForURL(`https://njump.me/${hex}`)
    await page.goto('/note/javascript:alert(1)/')
    await page.waitForURL((u) => u.pathname === '/')
  })
  test('unknown relay paths are looked up in place, at their own address', async ({ page }) => {
    await page.goto('/relays/wss/unknown-relay.example/')
    await expect(
      page.locator('[data-nf="relay"] [data-fallback="ok"], [data-nf="404"] .notfound'),
    ).toHaveCount(1)
    expect(new URL(page.url()).pathname).toBe('/relays/wss/unknown-relay.example/')
  })
})
