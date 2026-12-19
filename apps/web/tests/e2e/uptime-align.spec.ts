import { test, expect, type Page } from '@playwright/test'

// The 30-day uptime bar sits at the same x on every row, whatever the width of the percentage to
// its right ("70.2%" vs "100.0%"), on rows with a figure but no per-day series, and on rows with no history ("—").
// The test fixture has no history, so the island's data twin is given the mixed shapes the owner saw.
const days = (v: number) => Array.from({ length: 30 }, (_, i) => (i % 7 === 3 ? v : 1))
const SHAPES = [
  { uptime30d: 100, uptimeDays: days(1) },
  { uptime30d: 70.2, uptimeDays: days(0.3) },
  { uptime30d: null, uptimeDays: null },
  { uptime30d: 9.5, uptimeDays: days(0) },
  { uptime30d: 99.9, uptimeDays: null },
]

async function withHistory(page: Page) {
  await page.route('**/relays/data.json', async (route) => {
    const res = await route.fetch()
    const body = await res.json()
    body.data = (body.data as Record<string, unknown>[]).map((r, i) => ({
      ...r,
      ...SHAPES[i % SHAPES.length],
    }))
    await route.fulfill({ response: res, json: body })
  })
}

// per row: the bar's (or its empty slot's) left edge and width, and the percentage's right edge
async function measure(page: Page) {
  return page.locator('td[data-col="uptime"]').evaluateAll((tds) =>
    tds.slice(0, 40).map((td) => {
      const bar = td.querySelector('.uptime, .uptime-slot')?.getBoundingClientRect()
      const text = td.textContent!.trim()
      const r = td.querySelector('.uptime-pct')?.getBoundingClientRect()
      return {
        text,
        bar: bar ? Math.round(bar.left * 2) / 2 : null,
        barW: bar ? Math.round(bar.width) : null,
        pctRight: r ? Math.round(r.right * 2) / 2 : null,
      }
    }),
  )
}

test('relays table: the uptime bar and the percentage are pinned on every row', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await withHistory(page)
  await page.goto('/relays/')
  await expect(page.locator('td[data-col="uptime"]').filter({ hasText: '70.2%' }).first()).toBeVisible()
  const s = await measure(page)
  const texts = new Set(s.map((x) => x.text))
  // the owner's three shapes are all on screen
  for (const t of ['100.0%', '70.2%', '—']) expect(texts, [...texts].join(' ')).toContain(t)
  expect(
    s.every((x) => x.bar != null && x.pctRight != null),
    JSON.stringify(s.slice(0, 6)),
  ).toBe(true)
  // one bar x, one bar width, one right edge for the figure, across every row
  expect(new Set(s.map((x) => x.bar)).size, JSON.stringify(s.slice(0, 6))).toBe(1)
  expect(new Set(s.map((x) => x.barW)).size).toBe(1)
  expect(new Set(s.map((x) => x.pctRight)).size).toBe(1)
})

test('relay tables on entity pages keep the same uptime layout', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/software/')
  await page.locator('tbody tr a').first().click()
  await expect(page.locator('td[data-col="uptime"]').first()).toBeVisible()
  const s = await measure(page)
  expect(s.length).toBeGreaterThan(0)
  expect(s.every((x) => x.bar != null && x.pctRight != null)).toBe(true)
  expect(new Set(s.map((x) => x.bar)).size).toBe(1)
})
