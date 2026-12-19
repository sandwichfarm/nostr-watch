import { expect, test } from '@playwright/test'

// The prose pages and the preferences drawer (mockups about.html, sources.html, 404.html, shell.js › openDrawer):
// every control they carry does what it says.

test('about: the copy buttons copy, with no script of the page’s own', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/about/')
  await expect(page.locator('.flow-step')).toHaveCount(4)
  await expect(page.locator('.flow-arrow')).toHaveCount(3)
  const btn = page.locator('button[data-copy$="/llms.txt"]')
  // the shell wires the delegated listener at idle
  await expect(async () => {
    await btn.click()
    await expect(btn).toHaveText('copied', { timeout: 500 })
  }).toPass()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^https:\/\/.+\/llms\.txt$/)
  await expect(btn).toHaveText('copy llms.txt url', { timeout: 3000 })
  await page.getByRole('button', { name: 'copy curl' }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^curl https:\/\/.+\/relays$/)
  // every path the agents table lists is served
  for (const code of await page.locator('table.dt code').allTextContents()) {
    if (!code.startsWith('/')) continue
    expect((await page.request.get(code)).status(), code).toBe(200)
  }
})

test('404: the board, the buttons, the relay guess and ⌘K', async ({ page }) => {
  await page.goto('/this-page-does-not-exist/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('404 · no signal')
  await expect(page.locator('.notfound svg.glyph rect.h')).toHaveCount(4) // only the live cell is lit
  await expect(page.getByRole('link', { name: 'try it as a relay' })).toHaveAttribute('href', '/relays/_/')
  await expect(page.getByRole('link', { name: 'browse relays' })).toHaveAttribute('href', '/relays/')
  // ⌘K focuses the header search (wired at idle by the status bar)
  const search = page.locator('.shell-header .search input')
  await expect(async () => {
    await page.keyboard.press('ControlOrMeta+k')
    await expect(search).toBeFocused({ timeout: 500 })
  }).toPass()
  await page.goto('/nos.lol/')
  await expect(page.getByRole('link', { name: 'try it as a relay' })).toHaveAttribute(
    'href',
    '/relays/_/?url=wss%3A%2F%2Fnos.lol%2F',
  )
})

test('sources: states follow the prefs, the tool list opens, the drawer changes the order', async ({
  page,
}) => {
  await page.goto('/sources/')
  const card = (s: string) => page.locator(`.src-card[data-src="${s}"]`)
  await expect(card('rest').locator('.badge.live')).toHaveText('serving')
  await card('cvm').getByRole('button', { name: 'tool list' }).click()
  await expect(page.locator('#cvm-tools')).toBeVisible()
  await expect(page.locator('#cvm-tools code')).toHaveText([
    'relays/online',
    'relays/offline',
    'relays/state',
    'monitors/list',
  ])
  await page.keyboard.press('Escape')
  await expect(page.locator('#cvm-tools')).toBeHidden()

  await page.getByRole('link', { name: 'change in preferences' }).click()
  const drawer = page.getByRole('dialog', { name: 'preferences' })
  await expect(drawer).toBeVisible()
  await expect(drawer.locator('.pref-group').first()).toHaveAttribute('data-group', 'data')
  await drawer.getByRole('switch', { name: 'enable api' }).click()
  await expect(card('rest')).toHaveClass(/\boff\b/)
  await expect(card('rest').locator('[data-src-state]')).toHaveText('disabled')
  await expect(card('cvm').locator('.badge.live')).toHaveText('serving')
  await expect(page.locator('[data-order]')).toHaveText('api › cvm › nip-66')
  await expect(page.locator('tr[data-cap="relays.list"] td[data-cell]').first()).toHaveText('off')
  await drawer.getByRole('button', { name: 'close' }).click()
  await expect(drawer).toHaveCount(0)
  await expect(page.locator('.scrim')).toHaveCount(0)
})

test('the status bar’s preferences opens the drawer; it changes prefs live and closes', async ({ page }) => {
  await page.goto('/about/')
  const menu = page.locator('.statusbar details.menu')
  const drawer = page.getByRole('dialog', { name: 'preferences' })
  await expect(async () => {
    await menu.locator('summary').click()
    await menu.getByRole('link', { name: 'preferences' }).click()
    await expect(drawer).toBeVisible({ timeout: 1000 })
  }).toPass()
  await expect(page).toHaveURL(/\/about\/$/)
  await expect(drawer.getByRole('button', { name: 'close' })).toBeFocused()
  await expect(drawer.getByRole('link', { name: 'all settings' })).toHaveAttribute('href', '/preferences/')
  await drawer.locator('[data-pref="appearance.scheme"]').getByRole('button', { name: 'light' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-scheme', 'light')
  await drawer.getByRole('searchbox', { name: 'search settings' }).fill('density')
  await expect(drawer.locator('.pref:visible')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(drawer).toHaveCount(0)
  // the scrim closes it too
  await menu.locator('summary').click()
  await menu.getByRole('link', { name: 'preferences' }).click()
  await expect(drawer).toBeVisible()
  await page.locator('.scrim').click({ position: { x: 20, y: 300 } })
  await expect(drawer).toHaveCount(0)
})

test('no preference label is clipped on a phone or in the drawer', async ({ page }) => {
  // a label is clipped when its text has no box, leaves the viewport, or is drawn under its row's control
  const clipped = () =>
    page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('.pref .lbl')]
        .filter((l) => l.offsetParent)
        .filter((l) => {
          const range = document.createRange()
          range.selectNodeContents(l.firstChild!)
          const t = range.getBoundingClientRect()
          const c = l.parentElement!.querySelector('.ctl')!.getBoundingClientRect()
          const under = t.right > c.left && t.left < c.right && t.bottom > c.top && t.top < c.bottom
          return t.width === 0 || t.right > innerWidth || under
        })
        .map((l) => l.textContent?.trim()),
    )
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/preferences/')
  await expect(page.locator('.pref[data-pref="sources.order"] .srcrow').first()).toBeVisible()
  expect(await clipped()).toEqual([])
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/sources/')
    await page.locator('[data-open-prefs]').click()
    await expect(page.locator('aside.drawer .pref').first()).toBeVisible()
    expect(await clipped()).toEqual([])
  }
})
