import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

// M10.3: 0 serious or critical axe violations on the key routes, dark and light (default refined skin), plus a
// pass on a second skin. Uses the URL prefs (?scheme, ?skin) the head script applies before first paint.
const ROUTES = [
  '/',
  '/relays/',
  '/compare/',
  '/relays/wss/2-25-5-92.sslip.io/',
  '/relays/wss/2-25-5-92.sslip.io/checks/',
  '/relays/wss/2-25-5-92.sslip.io/info/',
  '/monitors/',
  '/monitors/npub1nwza2nxyhjyx6crc97qdvahyr0rr0mf7e3ea9w664wkufxwk5dqqt8x00m/',
  '/operators/',
  '/operators/npub1lqulkec5tx98yv7snk759tuzejtcr5865468fuvyrtuskhynpyush5qaf3/',
  '/software/',
  '/software/strfry/',
  '/software/strfry/git/',
  '/software/ditto-relay/git/',
  '/about/',
  '/sources/',
  '/preferences/',
  '/this-page-does-not-exist/',
]

// Island routes: analyze the mounted UI, not just the static fallback it replaces.
const MOUNTED: Record<string, string> = {
  '/relays/': '[data-testid="relays-scroll"] tbody tr[data-url]',
  // the empty comparison; compare.spec.ts checks one with relays in it
  '/compare/': '[data-compare-empty]',
  // the build-time render has the same rows: wait for the island's (it drops the static marker)
  '/monitors/': '[data-testid="monitors-scroll"]:not([data-static-table]) tbody tr',
  // the build-time render has the same rows: wait for the island's (it drops the static marker)
  '/operators/': '[data-testid="operators-scroll"]:not([data-static-table]) tbody tr',
  // the build-time render has the same rows: wait for the island's (it drops the static marker)
  '/software/': '[data-testid="software-scroll"]:not([data-static-table]) tbody tr',
  '/relays/wss/2-25-5-92.sslip.io/checks/': '[data-checks-island][data-checks-live]',
  // the mounted rows (segmented controls, switches, skin swatches, source rows)
  '/preferences/': '[data-prefs-island] .pref[data-pref="sources.order"] .srcrow',
}

async function serious(page: import('@playwright/test').Page, route: string) {
  await expect(page.locator('main')).toBeVisible()
  if (MOUNTED[route]) await expect(page.locator(MOUNTED[route]).first()).toBeVisible()
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map(
      (v) =>
        `${v.id} (${v.impact}): ${v.nodes
          .map((n) => n.target.join(' '))
          .slice(0, 5)
          .join(' | ')}`,
    )
}

for (const scheme of ['dark', 'light'] as const)
  test(`axe: key routes, ${scheme}`, async ({ page }) => {
    test.setTimeout(120_000)
    const found: Record<string, string[]> = {}
    for (const r of ROUTES) {
      await page.goto(`${r}?scheme=${scheme}&motion=off`)
      await expect(page.locator('html')).toHaveAttribute('data-scheme', scheme)
      const v = await serious(page, r)
      if (v.length) found[r] = v
    }
    expect(found).toEqual({})
  })

test('axe: second skin (paper), dark and light', async ({ page }) => {
  test.setTimeout(60_000)
  const found: Record<string, string[]> = {}
  for (const scheme of ['dark', 'light'])
    for (const r of ['/', '/relays/', '/relays/wss/2-25-5-92.sslip.io/']) {
      await page.goto(`${r}?skin=paper&scheme=${scheme}&motion=off`)
      await expect(page.locator('html')).toHaveAttribute('data-skin', 'paper')
      const v = await serious(page, r)
      if (v.length) found[`${scheme} ${r}`] = v
    }
  expect(found).toEqual({})
})

test('axe: the preferences drawer, dark and light', async ({ page }) => {
  const found: Record<string, string[]> = {}
  for (const scheme of ['dark', 'light'] as const) {
    await page.goto(`/sources/?scheme=${scheme}&motion=off`)
    await page.locator('[data-open-prefs]').click()
    await expect(page.locator('aside.drawer .pref').first()).toBeVisible()
    const v = await serious(page, 'drawer')
    if (v.length) found[scheme] = v
  }
  expect(found).toEqual({})
})
