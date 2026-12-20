import { expect, test, type Page } from '@playwright/test'
import { accountFixture, probeFixture } from './helpers/account'
import { useRelaySnapshot } from './helpers/snapshot'

const shot = (page: Page, name: string) =>
  process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined

function menu(page: Page) {
  const root = page.locator('[data-probe-menu]')
  return {
    trigger: root.locator('.probe-switch'),
    lists: root.getByRole('button', { name: /^lists/ }),
    submenu: root.getByRole('group', { name: 'relay lists to check' }),
    frequency: root.getByRole('group', { name: 'check each relay every' }),
    consent: page.getByRole('dialog', { name: 'Allow local probes?' }),
  }
}

test('checks only the relays in the chosen lists, and shows the results again on the next visit', async ({
  page,
}) => {
  const { signIn } = await accountFixture(page)
  const { workers, frames } = await probeFixture(page)
  const checks = () => frames.filter((op) => op === 'REQ').length
  await page.goto('/monitors/local/?motion=off')
  await signIn()
  const { trigger, lists, submenu, consent } = menu(page)
  await trigger.click()
  await lists.click()
  await expect(submenu.getByRole('searchbox')).toHaveCount(0)
  await expect(submenu).not.toContainText('blocked relays')
  await expect(submenu).not.toContainText('private relays')
  await submenu.getByRole('checkbox', { name: /favorites/ }).check()
  await submenu.getByRole('checkbox', { name: /Community/ }).check()
  await shot(page, 'menu-lists')
  await submenu.getByRole('button', { name: 'check 3 relays' }).click()
  await expect(consent).toContainText('Lists mode')
  expect(workers).toEqual([])
  await consent.getByRole('checkbox').check()
  await consent.getByRole('button', { name: 'allow local probes' }).click()
  await expect(trigger).toContainText('lists')
  const results = page.getByRole('table', { name: 'local checks' }).locator('tbody .host')
  await expect(results).toHaveCount(3)
  await expect(results.filter({ hasText: /^\s*(river|garden|lighthouse)\.example/ })).toHaveCount(3)
  expect(checks()).toBe(3)
  await page.getByRole('button', { name: 'lists', exact: true }).first().click()
  await shot(page, 'local-tests')

  // A relay outside the lists is left alone, and a new visit starts from the saved results.
  await page.goto('/relays/wss/2-25-5-92.sslip.io/?motion=off')
  await expect(page.getByRole('button', { name: 'account, Rowan' })).toBeVisible()
  await expect(trigger).toContainText('lists')
  await page.goto('/monitors/local/?motion=off')
  await expect(results).toHaveCount(3)
  await expect(page.locator('main')).toContainText('3 in your lists')
  await expect(page.getByRole('button', { name: 'check my lists' })).toBeVisible()
  expect(checks()).toBe(3)
})

test('a local probe flashes the changed checker count in the relay directory', async ({ page }) => {
  await useRelaySnapshot({ page })
  const { signIn } = await accountFixture(page)
  await probeFixture(page)
  await page.route('**/relays/data.json', (route) =>
    route.fulfill({ json: { data: [{ url: 'wss://garden.example/', state: 'online', seenBy: 1 }] } }),
  )
  await page.goto('/relays/?motion=reduced')
  const row = page.locator('tr[data-url="wss://garden.example/"]')
  const seen = row.locator('[data-col="seen"]')
  await expect(seen).toHaveText(/^1\//)
  await signIn()
  const { trigger, lists, submenu, consent } = menu(page)
  await trigger.click()
  await lists.click()
  await submenu.getByRole('checkbox', { name: /favorites/ }).check()
  await submenu.getByRole('button', { name: 'check 2 relays' }).click()
  await consent.getByRole('checkbox').check()
  await consent.getByRole('button', { name: 'allow local probes' }).click()
  await expect(seen).toHaveText(/^2\//)
  await expect(row).toHaveClass(/animate-flash/)
  await expect(seen).toHaveClass(/changed/)
  await expect(row).not.toHaveClass(/animate-flash/)
})

test('results survive closing the tab, per account, until sign-out', async ({ context, page }) => {
  const { signIn } = await accountFixture(page)
  const { frames } = await probeFixture(page)
  await page.goto('/monitors/local/?motion=off')
  await signIn()
  await page.getByRole('textbox', { name: 'relay address' }).fill('wss://garden.example')
  await page.getByRole('button', { name: 'probe locally' }).click()
  await page.getByRole('button', { name: 'allow local probes' }).click()
  await expect(page.getByRole('table', { name: 'local checks' })).toContainText('garden.example')
  await page.close()

  const next = await context.newPage()
  await next.routeWebSocket(/^wss?:/, (ws) =>
    ws.onMessage((raw) => {
      const [op, id] = JSON.parse(String(raw))
      if (op === 'REQ') ws.send(JSON.stringify(['EOSE', id]))
    }),
  )
  const before = frames.length
  await next.goto('/monitors/local/?motion=off')
  await expect(next.getByRole('table', { name: 'local checks' })).toContainText('garden.example')
  expect(frames.length).toBe(before)
  await next.getByRole('button', { name: /^account, / }).click()
  await next.getByRole('button', { name: 'sign out' }).click()
  await expect(next.getByRole('table', { name: 'local checks' })).toContainText('no checks yet')
  expect(await next.evaluate(() => Object.keys(localStorage).filter((k) => /local-tests/.test(k)))).toEqual(
    [],
  )
})

test('a long set of lists scrolls and filters, and Escape returns to the modes', async ({ page }) => {
  const { signIn } = await accountFixture(page, 14)
  await page.goto('/monitors/local/?motion=off')
  await signIn()
  const { trigger, lists, submenu } = menu(page)
  await trigger.click()
  await lists.press('Enter')
  const filter = submenu.getByRole('searchbox', { name: 'filter lists' })
  await expect(filter).toBeVisible()
  await expect(submenu).toBeInViewport({ ratio: 0.99 })
  await submenu.getByRole('checkbox', { name: /favorites/ }).check()
  await filter.fill('group 1')
  await expect(submenu.getByRole('checkbox')).toHaveCount(6)
  await submenu.getByRole('checkbox', { name: /Reading group 12/ }).check()
  await shot(page, 'menu-filter')
  await page.keyboard.press('Escape')
  await expect(submenu).toBeHidden()
  await expect(lists).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(lists).toBeHidden()
})

test('signed out, lists mode offers sign-in instead of an empty menu', async ({ page }) => {
  await accountFixture(page)
  await page.goto('/preferences/?motion=off')
  const { trigger, lists, submenu } = menu(page)
  await trigger.click()
  await lists.click()
  await submenu.getByRole('button', { name: 'sign in' }).click()
  await expect(page.getByRole('dialog', { name: 'sign in' })).toBeVisible()
})

test('the check frequency is shared by the menu, Local tests and preferences', async ({ page }) => {
  await useRelaySnapshot({ page })
  await page.goto('/preferences/?motion=off')
  const { trigger, frequency } = menu(page)
  const row = page.locator('[data-pref="local.every"]')
  await expect(row.getByRole('button', { name: '24h' })).toHaveAttribute('aria-pressed', 'true')
  await trigger.click()
  await frequency.getByRole('button', { name: '4h', exact: true }).click()
  await expect(row.getByRole('button', { name: '4h', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await row.getByRole('button', { name: 'custom' }).click()
  const custom = row.getByRole('textbox', { name: 'custom check frequency' })
  await custom.fill('soon')
  await row.getByRole('button', { name: 'set', exact: true }).click()
  await expect(row.getByRole('alert')).toContainText('10m to 30d')
  await custom.fill('1d 12h')
  await custom.press('Enter')
  await expect(custom).toHaveValue('36h')
  await row.scrollIntoViewIfNeeded()
  await shot(page, 'preferences')
  await page.goto('/monitors/local/?motion=off')
  await expect(page.locator('main')).toContainText('kept between visits for 36h')
})

test.describe('phone', () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true })
  test('the lists open inside the menu and stay on screen', async ({ page }) => {
    const { signIn } = await accountFixture(page, 14)
    await page.goto('/monitors/local/?motion=off')
    await signIn()
    const { trigger, lists, submenu } = menu(page)
    await trigger.tap()
    await lists.tap()
    await submenu.getByRole('checkbox', { name: /favorites/ }).tap()
    await shot(page, 'phone')
    await expect(page.locator('#probe-options')).toBeInViewport({ ratio: 0.99 })
    expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(360)
    await lists.tap()
    await expect(page.locator('[data-probe-menu]').getByRole('button', { name: /^passive/ })).toBeVisible()
    await expect(page.locator('#probe-options')).toBeInViewport({ ratio: 0.99 })
    // Turned sideways, the lists open beside the modes again.
    await page.setViewportSize({ width: 740, height: 360 })
    await expect(page.locator('#probe-options')).toBeInViewport({ ratio: 0.99 })
    await lists.tap()
    await expect(submenu).toBeInViewport({ ratio: 0.99 })
  })
})
