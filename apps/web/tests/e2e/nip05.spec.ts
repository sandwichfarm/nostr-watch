import { expect, test, type BrowserContext } from '@playwright/test'

// The operator page's NIP-05 check (ui/Nip05Check.astro, layouts/operator-head.ts), through the real remote-fetch
// service worker. Playwright routes the worker's own requests in Chromium, so the domain's nostr.json is mocked
// and nothing leaves the machine. The fixture operator claims the base identifier `_@end.the.fed.wtf`.
const PUBKEY = 'd49a9023a21dba1b3c8306ca369bf3243d8b44b8f0b6d1196607f7b0990fa8df'
const PAGE = '/operators/npub16jdfqgazrkapk0yrqm9rdxlnys7ck39c7zmdzxtxqlmmpxg04r0sd733sv/'
const NOSTR_JSON = 'https://end.the.fed.wtf/.well-known/nostr.json?name=_'

type Answer = { pubkey: string; delayMs?: number }

/** Serve the claim's nostr.json from a queue of answers (the last one repeats); returns the hit count. */
async function mockDomain(context: BrowserContext, answers: Answer[]): Promise<() => number> {
  let hits = 0
  await context.route(NOSTR_JSON, async (route) => {
    const a = answers[Math.min(hits, answers.length - 1)]!
    hits += 1
    if (a.delayMs) await new Promise((r) => setTimeout(r, a.delayMs))
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ names: { _: a.pubkey } }),
    })
  })
  return () => hits
}

test.describe('operator nip-05 check', () => {
  test('shows "Checking identifier…" first, then the domain in green with a ✓', async ({ context, page }) => {
    const hits = await mockDomain(context, [{ pubkey: PUBKEY, delayMs: 1500 }])
    await page.goto(PAGE)
    const claim = page.locator('.relay-hero .nip05')
    const checking = claim.locator('.nip05-checking')
    await expect(checking).toBeVisible()
    await expect(checking).toHaveText('Checking identifier…')
    await expect(claim.locator('.nip05-spin')).toBeVisible()
    // the identifier is not shown until it has been checked
    await expect(claim.locator('.nip05-ok')).toBeHidden()
    await expect(claim.locator('.nip05-bad')).toBeHidden()

    const ok = claim.locator('.nip05-ok')
    await expect(ok).toBeVisible({ timeout: 10_000 })
    await expect(checking).toBeHidden()
    // the base identifier `_@domain` reads as the domain; no "nip-05" prefix
    await expect(ok).toHaveText('✓end.the.fed.wtf (verified)')
    await expect(page.locator('.relay-hero .hero-sub')).not.toContainText(/nip-05|_@/i)
    const green = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--primary-text').trim(),
    )
    expect(await ok.evaluate((el) => getComputedStyle(el).color)).toBe(
      await page.evaluate((c) => {
        const s = document.createElement('span')
        s.style.color = c
        document.body.append(s)
        const v = getComputedStyle(s).color
        s.remove()
        return v
      }, green),
    )
    await expect(claim.locator('[data-nip05-recheck]')).toBeHidden()
    expect(hits()).toBe(1)
  })

  test('a claim that does not resolve is red with a ✗ and rechecks on click', async ({ context, page }) => {
    const hits = await mockDomain(context, [
      { pubkey: 'e'.repeat(64) },
      { pubkey: 'e'.repeat(64), delayMs: 800 },
      { pubkey: PUBKEY, delayMs: 800 },
    ])
    await page.goto(PAGE)
    const claim = page.locator('.relay-hero .nip05')
    const bad = claim.locator('.nip05-bad')
    await expect(bad).toBeVisible({ timeout: 10_000 })
    await expect(bad.locator('.nip05-bad-id')).toHaveText('end.the.fed.wtf')
    await expect(bad.locator('.nip05-mark')).toHaveText('✗')
    const recheck = claim.getByRole('button', { name: 'recheck end.the.fed.wtf' })
    await expect(recheck).toBeVisible()

    // a failed recheck: checking again, then red again
    await recheck.click()
    await expect(claim.locator('.nip05-checking')).toBeVisible()
    await expect(bad).toBeVisible({ timeout: 10_000 })
    await expect(claim).toHaveAttribute('data-attempt', '2')

    // the next one resolves
    await recheck.click()
    await expect(claim.locator('.nip05-checking')).toBeVisible()
    await expect(claim.locator('.nip05-ok')).toBeVisible({ timeout: 10_000 })
    await expect(recheck).toBeHidden()
    expect(hits()).toBe(3)
  })

  test('a redirecting domain never verifies', async ({ context, page }) => {
    let sentinel = 0
    await context.route('https://sentinel.invalid/**', async (route) => {
      sentinel += 1
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{"names":{"_":"x"}}' })
    })
    await context.route(NOSTR_JSON, (route) =>
      route.fulfill({ status: 302, headers: { location: 'https://sentinel.invalid/nostr.json?name=_' } }),
    )
    await page.goto(PAGE)
    await expect(page.locator('.relay-hero .nip05-bad')).toBeVisible({ timeout: 10_000 })
    expect(sentinel).toBe(0)
  })
})
