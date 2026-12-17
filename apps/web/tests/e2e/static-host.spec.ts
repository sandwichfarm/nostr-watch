import { expect, test } from '@playwright/test'

// Served by scripts/static-server.mjs (plain files, no Astro): proves dist/ works on any static host.
test.describe('plain static host', () => {
  test('home renders without JavaScript', async ({ browser }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false, baseURL: 'http://127.0.0.1:4322' })
    const page = await ctx.newPage()
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('nostr.watch')
    await ctx.close()
  })

  test('sitemap is a static file', async ({ request }) => {
    const res = await request.get('/sitemap-index.xml')
    expect(res.status()).toBe(200)
  })
})
