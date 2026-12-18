import { expect, test, type Page } from '@playwright/test'

// The preferences rows the mockup has (preferences.html, js/prefs.js): each one changes the page, applied before
// first paint on a hard load and kept across soft navigations.

const store = (page: Page, prefs: Record<string, unknown>) =>
  page.addInitScript((p) => localStorage.setItem('nw.prefs.v1', JSON.stringify(p)), prefs)
const pick = (page: Page, key: string, label: string) =>
  page.locator(`.pref[data-pref="${key}"]`).getByRole('button', { name: label, exact: true })
const sw = (page: Page, key: string) => page.locator(`.pref[data-pref="${key}"] [role="switch"]`)

test('headings and type: the chosen face loads on demand and sets the headings and the interface', async ({
  page,
}) => {
  await page.goto('/preferences/')
  const h1 = page.locator('h1.px-h1')
  expect(await page.locator('link[data-display-css]').count()).toBe(0)
  await pick(page, 'appearance.display', 'silkscreen').click()
  await expect(page.locator('html')).toHaveAttribute('data-display', 'silkscreen')
  await expect(page.locator('link[data-display-css="silkscreen"]')).toHaveAttribute(
    'href',
    '/fonts/css/silkscreen.css',
  )
  await expect(h1).toHaveCSS('font-family', /Silkscreen/)
  await expect.poll(() => page.evaluate(() => document.fonts.check('16px Silkscreen'))).toBe(true)
  await pick(page, 'appearance.font', 'martian').click()
  await expect(page.locator('body')).toHaveCSS('font-family', /Martian Mono/)
  await expect.poll(() => page.evaluate(() => document.fonts.check('12px "Martian Mono"'))).toBe(true)
  // a hard load applies both before paint; a soft navigation keeps them
  await page.goto('/about/')
  await expect(page.locator('html')).toHaveAttribute('data-display', 'silkscreen')
  await expect(page.locator('html')).toHaveAttribute('data-font', 'martian')
  await page
    .getByRole('navigation', { name: 'primary' })
    .getByRole('link', { name: /relays/ })
    .click()
  await page.waitForURL('**/relays/')
  await expect(page.locator('html')).toHaveAttribute('data-display', 'silkscreen')
})

test('relay colours: off makes names, markers, chart series and map dots neutral, and stays off', async ({
  page,
}) => {
  await page.goto('/relays/')
  const name = page.locator('tr[data-url] a.host-link.rc:visible').first()
  await expect(name).toBeVisible()
  const tinted = await name.evaluate((el) => getComputedStyle(el).color)
  await page.goto('/preferences/')
  await sw(page, 'appearance.relayColors').click()
  await expect(page.locator('html')).not.toHaveAttribute('data-relay-colors', /.*/)
  await page
    .getByRole('navigation', { name: 'primary' })
    .getByRole('link', { name: /relays/ })
    .click()
  await page.waitForURL('**/relays/')
  // the soft navigation's new document carries data-relay-colors in its markup: the visitor's choice wins
  await expect(page.locator('html')).not.toHaveAttribute('data-relay-colors', /.*/)
  const link = page.locator('tr[data-url] a.host-link.rc:visible').first()
  await expect(link).toBeVisible()
  const plain = await link.evaluate((el) => getComputedStyle(el).color)
  expect(plain).not.toBe(tinted)
  expect(plain).toBe(await link.evaluate((el) => getComputedStyle(el.parentElement!).color))
  // the marker: every identicon cell in the muted colour
  const ident = await page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('tr[data-url] canvas.ident')
    if (!c) return null
    const d = c.getContext('2d')!.getImageData(0, 0, 5, 5).data
    const colours = new Set<string>()
    for (let i = 0; i < d.length; i += 4) if (d[i + 3]) colours.add(`${d[i]},${d[i + 1]},${d[i + 2]}`)
    return [...colours]
  })
  expect(ident).not.toBeNull()
  expect(ident!.length).toBe(1)
  // home: the monitors panel's monitor-globe is configured with tint off
  await page.goto('/')
  await expect(page.locator('iframe[src*="napplet=monitor-globe"]').first()).toHaveAttribute(
    'src',
    /[?&]rc=0/,
  )
})

test('scanlines: the faint lines show in dark mode on a skin that has them, and the switch removes them', async ({
  page,
}) => {
  await page.goto('/preferences/?skin=phosphor&scheme=dark')
  const after = () => page.evaluate(() => getComputedStyle(document.body, '::after').backgroundImage)
  await expect(page.locator('html')).toHaveAttribute('data-scan', '')
  expect(await after()).toMatch(/repeating-linear-gradient/)
  await sw(page, 'appearance.scanlines').click()
  await expect(page.locator('html')).not.toHaveAttribute('data-scan', /.*/)
  expect(await after()).toBe('none')
})

test('numbers and time: the build text and the live layers follow the chosen style', async ({ page }) => {
  await store(page, { 'appearance.numbers': 'dot', 'appearance.time': 'utc' })
  await page.goto('/about/')
  await expect(page.locator('html')).toHaveAttribute('data-numbers', 'dot')
  // the build wrote "1,394 public nip-66 events": regrouped at idle
  const note = page.locator('p.about-data')
  await expect(note).toContainText(/\d\.\d{3} public nip-66 events/)
  // a relay page's report times (time[data-ago]) show the time itself, in utc
  await page.goto('/relays/')
  const href = await page.locator('a.host-link[href^="/relays/wss/"]').first().getAttribute('href')
  await page.goto(href!)
  const t = page.locator('main time[data-ago]').first()
  if (await t.count()) await expect(t).toContainText(/utc$/)
  // the preferences row's own labels are not counts: they keep their grouping
  await page.goto('/preferences/')
  await expect(pick(page, 'appearance.numbers', '1,234')).toBeVisible()
  // back to the defaults, live: the same text returns to 1,394 without a reload
  await page.goto('/about/')
  await expect(note).toContainText(/\d\.\d{3}/)
  await page.evaluate(() => (document.documentElement.dataset.numbers = 'en'))
  await expect(note).toContainText(/\d,\d{3} public nip-66 events/)
})

test('time: the tables re-render live when the style changes, with no reload', async ({ page }) => {
  // the islands read numbers and time from reactive state (prefs/modes.svelte.ts); the e2e data has no count of
  // 1,000 or more in a table, so the time column carries the proof for both
  await store(page, { 'appearance.time': 'utc' })
  await page.goto('/monitors/')
  // the use column is first, then monitor, state, reports every, last report
  // The pinned browser monitor has no timestamp until a local probe completes.
  const last = page.locator('table tbody tr[data-pubkey]').first().locator('td').nth(4)
  await expect(last).toHaveText(/utc$/)
  await page.evaluate(() => (document.documentElement.dataset.time = 'relative'))
  await expect(last).toHaveText(/ago$|now$/)
  await page.evaluate(() => (document.documentElement.dataset.time = 'absolute'))
  await expect(last).toHaveText(/^(\d{4}-\d{2}-\d{2} )?\d{2}:\d{2}(:\d{2})?$/)
})
