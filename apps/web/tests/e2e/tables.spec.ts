import { test, expect } from '@playwright/test'
import { useRelaySnapshot } from './helpers/snapshot'

// the software page is the mockup's table.dt with its inline share bar (it has no presets or search): the header
// cells sort, in the URL; a share segment opens the relays table filtered to that family. Its build-time render
// has the same rows, so wait for the island.
test('software island mounts, sorts and keeps state in the URL; a share segment filters the relays', async ({
  page,
}) => {
  await page.goto('/software/')
  const scroll = page.getByTestId('software-scroll')
  await expect(scroll.locator('tbody tr').nth(1)).toBeVisible()
  await expect(page.locator('[data-static-table="software"]')).toHaveCount(0)

  // fixed viewport: on a short window the page itself does not scroll; the island scrolls internally
  await page.setViewportSize({ width: 1280, height: 400 })
  await expect.poll(() => scroll.evaluate((el) => el.scrollHeight > el.clientHeight + 1)).toBe(true)
  const pageScrolls = await page.evaluate(
    () => document.scrollingElement!.scrollHeight > document.scrollingElement!.clientHeight + 1,
  )
  expect(pageScrolls).toBe(false)
  await page.setViewportSize({ width: 1280, height: 720 })

  // most deployed first, with no header marked; a click sorts ascending
  const head = page.getByRole('columnheader', { name: 'deployed', exact: true })
  await expect(head).not.toHaveAttribute('aria-sort')
  const first = scroll.locator('tbody tr').first().locator('a')
  await expect(first).toHaveText('strfry')
  await head.click()
  await expect(page).toHaveURL(/sort=relays/)
  await expect(head).toHaveAttribute('aria-sort', 'ascending')
  await expect(first).not.toHaveText('strfry')

  await page.reload()
  await expect(page.getByRole('columnheader', { name: 'deployed', exact: true })).toHaveAttribute(
    'aria-sort',
    'ascending',
  )

  // the share bar's first segment is the most deployed family: it opens the relays table filtered to it
  await page.getByRole('link', { name: /^strfry [\d.]+%: open the relays running strfry$/ }).click()
  await expect(page).toHaveURL(/\/relays\/\?f=/)
  const relays = page.getByTestId('relays-scroll').locator('tbody tr[data-url]')
  await expect(relays.first()).toBeVisible()
  await expect(page.locator('.filter-chips')).toContainText('software is any of strfry')
  const families = await relays.locator('td[data-col="software"], td.software').allTextContents()
  expect(families.length).toBeGreaterThan(0)
  for (const f of families) expect(f.trim()).toMatch(/^strfry/)
})

// the family page's version bar scopes the page to one version, and "open in relays" carries the family
test('software family: a version scopes the stats, the map and the deployments', async ({ page }) => {
  await page.goto('/software/strfry/')
  const rows = page.locator('#sw-deployments tbody tr[data-version]:visible')
  const vitals = page.locator('[data-scope="vital"]')
  const all = await rows.count()
  const before = await vitals.allTextContents()
  expect(all).toBeGreaterThan(1)
  const map = page.locator('[data-slot-mount="software-places"]')
  await map.scrollIntoViewIfNeeded()
  const frame = map.locator('iframe')
  await expect(frame).toHaveAttribute('src', /places=/)
  const src = await frame.getAttribute('src')
  const entries = await page.evaluate(() => history.length)

  const seg = page.locator('[data-version-seg]').first()
  const version = (await seg.getAttribute('data-version-seg'))!
  await seg.click()
  await expect(seg).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => rows.count()).toBeLessThan(all)
  expect(new Set(await rows.evaluateAll((t) => t.map((x) => (x as HTMLElement).dataset.version)))).toEqual(
    new Set([version]),
  )
  expect(Number(await vitals.first().textContent())).toBeLessThan(Number(before[0]))
  await expect(page.getByRole('status').filter({ hasText: / of \d+ relays/ })).toHaveCount(1)
  // the map restarts on the version's places, without a step for the back button
  await expect(frame).not.toHaveAttribute('src', src!)
  await expect(frame).toHaveAttribute('src', /places=/)
  expect(await page.evaluate(() => history.length)).toBe(entries)

  await page.getByRole('button', { name: 'all versions' }).click()
  await expect(seg).toHaveAttribute('aria-pressed', 'false')
  await expect(seg).toBeFocused()
  await expect.poll(() => rows.count()).toBe(all)
  expect(await vitals.allTextContents()).toEqual(before)
  await expect(page.getByRole('link', { name: 'open in relays →' })).toHaveAttribute(
    'href',
    /^\/relays\/\?f=/,
  )
})

test('software family: the version bar stays under the header down to the deployments', async ({ page }) => {
  await page.goto('/software/strfry/')
  const dock = page.locator('[data-version-dock]')
  await expect(dock).not.toHaveAttribute('data-stuck')
  const height = (await dock.boundingBox())!.height
  await page.locator('#sw-deployments tbody tr:visible').last().scrollIntoViewIfNeeded()
  await expect(dock).toHaveAttribute('data-stuck')
  const header = (await page.locator('.shell-header').boundingBox())!
  const box = (await dock.boundingBox())!
  expect(Math.abs(box.y - (header.y + header.height))).toBeLessThanOrEqual(1)
  expect(box.height).toBeCloseTo(height, 0)
  // and works from there
  await page.locator('[data-version-seg]').first().click()
  await expect(page.locator('[data-version-seg]').first()).toHaveAttribute('aria-pressed', 'true')
  await expect(dock).toBeInViewport()
})

// the operators page is the mockup's table.dt with its search field (it has no presets): the header cells sort,
// the search narrows; both live in the URL. Its build-time render has the same rows, so wait for the island.
test('operators island mounts, sorts, searches and keeps state in the URL', async ({ page }) => {
  await page.goto('/operators/')
  const scroll = page.getByTestId('operators-scroll')
  await expect(scroll.locator('tbody tr').nth(1)).toBeVisible()
  await expect(page.locator('[data-static-table="operators"]')).toHaveCount(0)

  // fixed viewport: on a short window the page itself does not scroll; the island scrolls internally
  await page.setViewportSize({ width: 1280, height: 400 })
  await expect.poll(() => scroll.evaluate((el) => el.scrollHeight > el.clientHeight + 1)).toBe(true)
  const pageScrolls = await page.evaluate(
    () => document.scrollingElement!.scrollHeight > document.scrollingElement!.clientHeight + 1,
  )
  expect(pageScrolls).toBe(false)
  await page.setViewportSize({ width: 1280, height: 720 })

  // relays, most first, is the default order; a click sorts ascending
  const head = page.getByRole('columnheader', { name: 'relays', exact: true })
  await expect(head).toHaveAttribute('aria-sort', 'descending')
  await head.click()
  await expect(page).toHaveURL(/sort=/)
  await expect(head).toHaveAttribute('aria-sort', 'ascending')
  const rows = scroll.locator('tbody tr')
  const all = await rows.count()
  await page.getByRole('searchbox', { name: 'search operators' }).fill('tephen')
  await expect(page).toHaveURL(/q=tephen/)
  await expect(rows).toHaveCount(1)
  expect(all).toBeGreaterThan(1)

  await page.reload()
  await expect(page.locator('[data-static-table="operators"]')).toHaveCount(0)
  await expect(page.getByRole('columnheader', { name: 'relays', exact: true })).toHaveAttribute(
    'aria-sort',
    'ascending',
  )
  await expect(page.getByRole('searchbox', { name: 'search operators' })).toHaveValue('tephen')
  await expect(rows).toHaveCount(1)
  // a row opens its operator
  await rows.first().locator('td.num').first().click()
  await expect(page).toHaveURL(/\/operators\/npub1[a-z0-9]+\/$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('⚡tephen')
})

// the monitors page is the mockup's table.dt: the header cells sort, the presets live in the filter builder.
// Its build-time render has the same rows, so wait for the island to replace it before using the controls.
const monitorsMounted = (page: import('@playwright/test').Page) =>
  expect(page.locator('[data-static-table="monitors"]')).toHaveCount(0)
test('monitors island mounts, sorts and keeps state in the URL', async ({ page }) => {
  await page.goto('/monitors/')
  const scroll = page.getByTestId('monitors-scroll')
  await expect(scroll.locator('tbody tr').nth(1)).toBeVisible()
  await monitorsMounted(page)
  await expect(page.locator('[data-static-table="monitors"]')).toBeHidden()

  // fixed viewport: on a short window the page itself does not scroll; the island scrolls internally
  await page.setViewportSize({ width: 1280, height: 400 })
  await expect.poll(() => scroll.evaluate((el) => el.scrollHeight > el.clientHeight + 1)).toBe(true)
  const pageScrolls = await page.evaluate(
    () => document.scrollingElement!.scrollHeight > document.scrollingElement!.clientHeight + 1,
  )
  expect(pageScrolls).toBe(false)
  await page.setViewportSize({ width: 1280, height: 720 })

  const head = page.getByRole('columnheader', { name: 'relays', exact: true })
  await head.click()
  await expect(page).toHaveURL(/sort=/)
  await expect(head).toHaveAttribute('aria-sort', 'ascending')
  await page.getByRole('button', { name: /^filter/ }).click()
  await page.getByRole('group', { name: 'presets' }).getByRole('button', { name: 'all', exact: true }).click()
  await expect(page).toHaveURL(/preset=all/)

  await page.reload()
  await monitorsMounted(page)
  await expect(page.getByRole('columnheader', { name: 'relays', exact: true })).toHaveAttribute(
    'aria-sort',
    'ascending',
  )
})

test('monitors filter preset saves under its own namespace and survives navigation', async ({ page }) => {
  // a filter of its own: the default one is the built-in "all", and a copy of a preset is refused (item 14)
  const f = Buffer.from(JSON.stringify({ mode: 'and', items: [{ f: 'seen', op: 'gt', v: 3 }] })).toString(
    'base64url',
  )
  await page.goto(`/monitors/?f=${f}`)
  await expect(page.getByTestId('monitors-scroll').locator('tbody tr').nth(1)).toBeVisible()
  await monitorsMounted(page)
  await page.getByRole('button', { name: /^filter/ }).click()
  await page.getByLabel('preset name').fill('my monitors')
  await page.getByRole('button', { name: 'save as preset' }).click()
  await expect(page.getByRole('button', { name: 'my monitors' })).toBeVisible()
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('nw.presets.v1') ?? '{}'))
  expect(stored.tables.monitors.filters[0].name).toBe('my monitors')

  // client-side navigation away and back remounts the island
  await page.goto('/software/')
  await expect(page.getByTestId('software-scroll')).toBeVisible()
  await page.goto('/monitors/')
  await monitorsMounted(page)
  await page.getByRole('button', { name: /^filter/ }).click()
  await expect(page.getByRole('button', { name: 'my monitors' })).toBeVisible()
})

test('monitors: the map view, and the monitors a visitor chooses to use', async ({ page }) => {
  await useRelaySnapshot({ page })
  await page.goto('/monitors/')
  const scroll = page.getByTestId('monitors-scroll')
  await expect(scroll.locator('tbody tr').nth(1)).toBeVisible()
  await monitorsMounted(page)
  // the default monitors are used automatically
  await expect(page.locator('.mode-note')).toContainText('using the default monitors')
  await expect(scroll.getByRole('checkbox').first()).toBeChecked()

  // ticking another (shown once "hide inactive" is off) makes a choice of their own, saved in the preferences store
  await page.getByLabel('hide inactive').uncheck()
  const box = scroll.locator('tbody input[type=checkbox]:not(:checked)').first()
  await box.check()
  await expect(page.locator('.mode-note')).toContainText('your choice')
  const selected = () =>
    page.evaluate(
      () =>
        JSON.parse(localStorage.getItem('nw.prefs.v1') ?? '{}')['monitors.selected'] as string[] | undefined,
    )
  await expect.poll(async () => (await selected())?.length ?? 0).toBeGreaterThan(1)
  await page.reload()
  await monitorsMounted(page)
  await expect(page.locator('.mode-note')).toContainText('your choice')
  await page.getByRole('button', { name: 'use the defaults' }).click()
  await expect(page.locator('.mode-note')).toContainText('using the default monitors')
  await expect.poll(async () => (await selected()) ?? []).toEqual([])

  // the map view: the monitor-globe napplet's flat monitors layer in the mockup's panel
  await page.getByRole('button', { name: 'map', exact: true }).click()
  await expect(page).toHaveURL(/view=map/)
  await expect(page.locator('.scrollpane.pad > p.muted.note')).toContainText(
    /\d+ of \d+ monitors publish a geohash/,
  )
  const shell = page.frameLocator('[data-napplet-slot="monitors-map"] iframe')
  await expect(shell.locator('html[data-ready="true"]')).toHaveCount(1, { timeout: 15_000 })
  await expect(shell.frameLocator('#frame iframe').locator('canvas[data-projection]')).toHaveAttribute(
    'data-projection',
    'flat',
    { timeout: 15_000 },
  )
  await expect(shell.frameLocator('#frame iframe').locator('#app')).toHaveAttribute('data-layer', 'monitors')
  await expect(shell.frameLocator('#frame iframe').getByTestId('projections')).toBeVisible()
  await page.getByRole('button', { name: 'table', exact: true }).click()
  await expect(scroll.locator('tbody tr').nth(1)).toBeVisible()
})

test('relays: sources live in the status bar popover, which shares state with the prefs store', async ({
  page,
}) => {
  await useRelaySnapshot({ page })
  await page.goto('/relays/')
  await expect(page.getByTestId('relays-scroll').locator('tbody tr[data-url]').first()).toBeVisible()
  // the mockup toolbar has no sources button
  await expect(page.locator('[data-toolbar-sources]')).toHaveCount(0)
  const stored = () =>
    page.evaluate(
      () =>
        JSON.parse(localStorage.getItem('nw.prefs.v1') ?? '{}')['sources.enabled'] as string[] | undefined,
    )
  const trigger = page.locator('[data-source-popover]')
  await trigger.click()
  const rest = page.locator('.statusbar-pop [data-src="rest"] input[type="checkbox"]')
  const was = await rest.isChecked()
  await rest.click()
  await expect(rest).toBeChecked({ checked: !was })
  expect((await stored())?.includes('rest') ?? true).toBe(!was)
  // closed and opened again, the popover reads the same store
  await page.keyboard.press('Escape')
  await expect(page.locator('.statusbar-pop')).toHaveCount(0)
  await trigger.click()
  await expect(rest).toBeChecked({ checked: !was })
  // and back
  await rest.click()
  await expect(rest).toBeChecked({ checked: was })
  expect((await stored())?.includes('rest') ?? true).toBe(was)
})
