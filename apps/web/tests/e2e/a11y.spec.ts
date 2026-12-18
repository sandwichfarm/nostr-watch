import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

// M10.3: 0 serious or critical axe violations on the key routes, dark and light (default refined skin), plus a
// pass on a second skin. Uses the URL prefs (?scheme, ?skin) the head script applies before first paint.
const ROUTES = [
  '/',
  '/relays/',
  '/relays/wss/2-25-5-92.sslip.io/',
  '/relays/wss/2-25-5-92.sslip.io/checks/',
  '/relays/wss/2-25-5-92.sslip.io/info/',
  '/monitors/',
  '/monitors/npub1nwza2nxyhjyx6crc97qdvahyr0rr0mf7e3ea9w664wkufxwk5dqqt8x00m/',
  '/operators/',
  '/operators/npub1lqulkec5tx98yv7snk759tuzejtcr5865468fuvyrtuskhynpyush5qaf3/',
  '/software/',
  '/software/strfry/',
  '/about/',
  '/sources/',
  '/preferences/',
  '/this-page-does-not-exist/',
]

// Island routes: analyze the mounted UI, not just the static fallback it replaces.
const MOUNTED: Record<string, string> = {
  '/relays/': '[data-testid="relays-scroll"] tbody tr[data-url]',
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
  // Known issue, tracked in the napplet: https://github.com/sandwichfarm/nostr-watch/issues/1027
  // monitor-globe's pressed segment buttons (`.seg button[aria-pressed='true']`, napplets kit base.css) lack
  // contrast in the light scheme and the paper skin. Only that rule, only inside the monitor-globe frame, only
  // there: every other rule on the frame and the whole page stay checked. Remove once #1027 ships.
  const known = await page.evaluate(
    () =>
      document.documentElement.dataset.scheme === 'light' ||
      document.documentElement.dataset.skin === 'paper',
  )
  const inGlobe = async (sel: unknown) =>
    typeof sel === 'string' &&
    (await page.evaluate(
      (s) => !!document.querySelector(s)?.getAttribute('title')?.endsWith('· monitor-globe'),
      sel,
    ))
  for (const v of violations) {
    if (!known || v.id !== 'color-contrast') continue
    const keep = []
    for (const n of v.nodes) if (!(n.target.length > 1 && (await inGlobe(n.target[0])))) keep.push(n)
    v.nodes = keep
  }
  return violations
    .filter((v) => v.nodes.length > 0)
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
