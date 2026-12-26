import { expect, test, type Page } from '@playwright/test'
import type { Event } from 'nostr-tools/pure'
import { matchFilter, type Filter } from 'nostr-tools/filter'
import { fixtureInvoice } from '../fixtures/zap'
import { accountFixture } from './helpers/account'
import profiles from './fixtures/credit-profiles.json' with { type: 'json' }

const SANDWICH = 'e771af0b05c8e95fcdf6feb3500544d2fb1ccd384788e9f490bb3ee28e8ed66f'
const metadata = JSON.stringify([['text/plain', 'credits test invoice']])

/** The credited accounts' real signed profiles from in-process relays, and their payment provider answered here. */
async function world(page: Page, sockets = true) {
  if (sockets)
    await page.routeWebSocket(/^wss?:/, (ws) =>
      ws.onMessage((raw) => {
        const [op, id, ...filters] = JSON.parse(String(raw))
        if (op !== 'REQ') return
        for (const e of profiles as Event[])
          if (filters.some((f: Filter) => matchFilter(f, e))) ws.send(JSON.stringify(['EVENT', id, e]))
        ws.send(JSON.stringify(['EOSE', id]))
      }),
    )
  await page.route(/^https:\/\/(blssm\.us|nostr\.watch)\//, (r) =>
    r.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg viewBox="0 0 8 8" xmlns="http://www.w3.org/2000/svg"><path fill="#f9a449" d="M0 0h8v8H0z"/></svg>',
    }),
  )
  const paid: string[] = []
  await page.context().route('https://sandwich.farm/**', async (route) => {
    const url = new URL(route.request().url())
    const headers = { 'access-control-allow-origin': '*' }
    if (url.pathname === '/.well-known/lnurlp/bread')
      return route.fulfill({
        json: {
          tag: 'payRequest',
          callback: 'https://sandwich.farm/invoice',
          minSendable: 1000,
          maxSendable: 100000000,
          metadata,
        },
        headers,
      })
    if (url.pathname !== '/invoice') return route.fulfill({ status: 404, headers })
    paid.push(url.searchParams.get('amount') ?? '')
    const sats = Number(url.searchParams.get('amount')) / 1000
    await route.fulfill({ json: { pr: await fixtureInvoice({ sats, description: metadata }) }, headers })
  })
  return paid
}

async function open(page: Page) {
  const heart = page.getByRole('button', { name: 'about nostr.watch' })
  await expect(heart).toHaveAttribute('data-hydrated', '')
  await heart.click()
  const dialog = page.getByRole('dialog', { name: 'nostr.watch' })
  await expect(dialog).toBeVisible()
  return dialog
}

/** The interface scale for large screens follows a resize a frame later: measure once it has. */
async function resize(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height })
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
}

/** Nothing in the modal may scroll, be cut off, or leave its box; every visible project card stays readable. */
async function fits(page: Page) {
  const issues = await page.evaluate(() => {
    const d = document.querySelector<HTMLElement>('dialog.credits')!
    const box = d.getBoundingClientRect()
    const out: string[] = []
    const shown = (e: Element) =>
      e.checkVisibility({ visibilityProperty: true }) && e.getClientRects().length > 0
    const name = (e: Element) => `${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]}`
    if (box.top < 0 || box.bottom > innerHeight + 0.5 || box.right > innerWidth + 0.5)
      out.push('dialog off screen')
    for (const e of [d, ...d.querySelectorAll<HTMLElement>('*')]) {
      if (!shown(e) || e.closest('svg')) continue
      const style = getComputedStyle(e)
      const r = e.getBoundingClientRect()
      if (/auto|scroll/.test(style.overflowY) && !e.matches('input')) out.push(`scrollable ${name(e)}`)
      if (
        style.overflowY !== 'visible' &&
        e.scrollHeight > e.clientHeight + 1 &&
        !e.matches('input, .shot, .story')
      )
        out.push(`clipped ${name(e)} ${e.scrollHeight}>${e.clientHeight}`)
      if (
        r.bottom > box.bottom + 0.5 ||
        r.right > box.right + 0.5 ||
        r.top < box.top - 0.5 ||
        r.left < box.left - 0.5
      )
        out.push(`outside ${name(e)}`)
    }
    for (const card of d.querySelectorAll<HTMLElement>('.grid[data-active] .proj'))
      if (card.getBoundingClientRect().height < 22) out.push(`card too short: ${card.textContent?.trim()}`)
    if (document.documentElement.scrollHeight > innerHeight + 1 && d.scrollHeight > d.clientHeight)
      out.push('page scrolls')
    return [...new Set(out)]
  })
  expect(issues).toEqual([])
}

// Phones upright and on their side, tablets, short and tall desktop windows, and one screen large enough for the
// interface scale. A window both narrower than a phone on its side and shorter than a phone upright is not a device.
const WIDTHS = [320, 360, 390, 430, 480, 540, 560, 568, 600, 640, 667, 720, 768, 900, 1024, 1280, 1600, 2560]
const HEIGHTS = [320, 375, 420, 480, 500, 540, 560, 600, 640, 700, 720, 800, 900, 1100, 1440]

for (const width of WIDTHS)
  test(`credits never scroll at ${width} px wide: the first page, every tab and both zap steps fit at every height`, async ({
    page,
  }) => {
    test.setTimeout(90_000)
    const heights = HEIGHTS.filter((height) => width >= 568 || height >= 480)
    await page.setViewportSize({ width, height: heights[0]! })
    const paid = await world(page)
    await page.goto('/about/?motion=off')
    const dialog = await open(page)
    const more = dialog.getByRole('button', { name: 'more projects' })
    for (const height of heights) {
      await test.step(`${width}×${height}`, async () => {
        await resize(page, width, height)
        await expect(dialog.getByText('October 2022')).toBeVisible()
        await expect(dialog.getByRole('button', { name: 'Zap nostr.watch' })).toBeVisible()
        await fits(page)
        const home = await dialog.boundingBox()
        await more.click()
        await dialog.getByRole('tab', { name: 'nostr' }).click()
        await expect(dialog.getByRole('tabpanel', { name: 'nostr' }).getByRole('link')).toHaveCount(7)
        await fits(page)
        const size = await dialog.boundingBox()
        // beside the story the projects take the first page's size; in one column, the height the dialog may have
        if (width >= 560) expect(size).toEqual(home)
        for (const [tab, count] of [
          ['linux', 5],
          ['other', 3],
        ] as const) {
          await dialog.getByRole('tab', { name: tab }).click()
          await expect(dialog.getByRole('tabpanel', { name: tab }).getByRole('link')).toHaveCount(count)
          await fits(page)
          // every list shares one cell: a tab never resizes the modal
          expect(await dialog.boundingBox()).toEqual(size)
        }
        await dialog.getByRole('button', { name: 'back' }).click()
        await expect(more).toBeFocused()
        await dialog.getByRole('button', { name: 'Zap sandwich' }).click()
        await expect(dialog.getByText('bread@sandwich.farm')).toBeVisible()
        await fits(page)
        await dialog.getByRole('button', { name: '5,000' }).click()
        await dialog.getByRole('button', { name: 'Create invoice' }).click()
        await expect(dialog.getByRole('img', { name: 'Lightning invoice QR code' })).toBeVisible()
        await expect(dialog.getByRole('link', { name: 'Open wallet' })).toHaveAttribute(
          'href',
          /^lightning:lnbc/,
        )
        await fits(page)
        await dialog.getByRole('button', { name: 'back' }).click()
      })
    }
    expect(paid).toEqual(heights.map(() => '5000000'))
  })

test('the header keeps its controls on one row on every phone width, signed out and signed in', async ({
  page,
}) => {
  const { signIn } = await accountFixture(page)
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/about/?motion=off')
  const overflow = async () => {
    const out: number[] = []
    for (const width of [320, 340, 360, 366, 375, 390, 400, 414, 480]) {
      await page.setViewportSize({ width, height: 640 })
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) out.push(width)
      const header = await page.locator('.shell-header').boundingBox()
      const last = await page.locator('[data-account-slot]').boundingBox()
      if (last!.x + last!.width > header!.width + 0.5) out.push(-width)
    }
    return out
  }
  await expect(page.getByRole('button', { name: 'about nostr.watch' })).toHaveAttribute('data-hydrated', '')
  expect(await overflow()).toEqual([])
  await signIn()
  expect(await overflow()).toEqual([])
})

test('the first page fits a signed-in visitor at every size', async ({ page }) => {
  test.setTimeout(120_000)
  const { signIn, addEvents } = await accountFixture(page)
  addEvents(profiles as Event[])
  await world(page, false)
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/about/?motion=off')
  await signIn()
  const dialog = await open(page)
  await expect(dialog.getByRole('button', { name: 'Follow sandwich' })).toBeEnabled({ timeout: 15000 })
  for (const width of WIDTHS)
    for (const height of HEIGHTS.filter((h) => width >= 568 || h >= 480)) {
      await resize(page, width, height)
      await test.step(`${width}×${height}`, () => fits(page))
    }
  await dialog.getByRole('button', { name: 'Follow sandwich' }).click()
  await expect(dialog.getByRole('button', { name: 'Following sandwich' })).toBeDisabled()
  for (const width of WIDTHS) {
    await resize(page, width, width >= 568 ? 320 : 480)
    await test.step(`following at ${width}`, () => fits(page))
  }
})

test('the projects are a page of their own, reached from the maintainer’s card', async ({ page }) => {
  await world(page)
  const shots: string[] = []
  page.on('request', (r) => {
    if (new URL(r.url()).pathname.startsWith('/credits/')) shots.push(r.url())
  })
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/about/?motion=off')
  const dialog = await open(page)
  await expect(dialog.getByRole('tablist')).toHaveCount(0)
  await expect(dialog.getByRole('link')).toHaveCount(0)
  const more = dialog.getByRole('button', { name: 'more projects' })
  await expect(more).toHaveCount(1)
  await expect(
    dialog.locator('.person', { hasText: 'sandwich' }).getByRole('button', { name: 'more projects' }),
  ).toBeVisible()
  expect(shots).toEqual([])
  await more.click()
  await expect(dialog.getByRole('tab', { name: 'nostr' })).toBeFocused()
  await expect(dialog.getByRole('tabpanel', { name: 'nostr' }).getByRole('link')).toHaveCount(7)
  await expect(dialog.getByRole('button', { name: 'Zap sandwich' })).toBeHidden()
  await expect.poll(() => shots.length).toBe(7)
  await page.keyboard.press('ArrowRight')
  await expect(dialog.getByRole('tab', { name: 'linux' })).toBeFocused()
  await dialog.getByRole('button', { name: 'back' }).click()
  await expect(dialog.getByRole('tablist')).toHaveCount(0)
  await expect(more).toBeFocused()
  // the modal opens on its first page again, and the page of projects remembers its tab
  await more.click()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await open(page)
  await expect(dialog.getByRole('tablist')).toHaveCount(0)
  await more.click()
  await expect(dialog.getByRole('tab', { name: 'linux' })).toHaveAttribute('aria-selected', 'true')
})

test('project cards show screenshots when there is room and step down to text when there is not', async ({
  page,
}) => {
  await world(page)
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/about/?motion=off')
  const dialog = await open(page)
  await dialog.getByRole('button', { name: 'more projects' }).click()
  const card = dialog.getByRole('link', { name: /nsyte/ })
  await expect(card.locator('img')).toBeVisible()
  await expect(card).toHaveAttribute('href', 'https://nsyte.run')
  await expect(card.locator('img')).toHaveJSProperty('complete', true)
  expect(await card.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(480)
  // a tab's screenshots are not fetched until it is shown
  await expect(dialog.locator('#credits-panel-linux img')).toHaveCount(0)
  await page.setViewportSize({ width: 360, height: 480 })
  await expect(card.locator('img')).toBeHidden()
  await expect(card).toContainText('Publish websites to nostr and Blossom')
  await page.setViewportSize({ width: 667, height: 320 })
  await expect(card.getByText('nsyte', { exact: true })).toBeVisible()
  await fits(page)
})

test('the heart shimmers until the modal has been opened once, then stays still', async ({ page }) => {
  await world(page)
  await page.goto('/about/')
  const heart = page.getByRole('button', { name: 'about nostr.watch' })
  await expect(heart).toHaveAttribute('data-fresh', '')
  const moving = () => heart.locator('svg').evaluate((svg) => getComputedStyle(svg).animationName)
  expect(await moving()).toBe('credits-glow')
  const dialog = await open(page)
  await expect(heart).not.toHaveAttribute('data-fresh')
  expect(await moving()).toBe('none')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await page.reload()
  await expect(heart).toHaveAttribute('data-hydrated', '')
  await expect(heart).not.toHaveAttribute('data-fresh')
  // the modal survives a soft navigation and closes with it
  await open(page)
  await page.keyboard.press('Escape')
  await page.locator('.shell-header').getByRole('link', { name: 'preferences' }).click()
  await expect(page).toHaveURL(/\/preferences\/$/)
  await expect(await open(page)).toContainText('October 2022')
})

test('a visitor who prefers reduced motion gets a still heart', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/about/')
  const heart = page.getByRole('button', { name: 'about nostr.watch' })
  await expect(heart).toHaveAttribute('data-fresh', '')
  expect(await heart.locator('svg').evaluate((svg) => getComputedStyle(svg).animationName)).toBe('none')
})

test('follow asks a signed-out visitor to sign in, then adds one person to their contact list', async ({
  page,
}) => {
  const { sent, publications, addEvents } = await accountFixture(page)
  addEvents(profiles as Event[])
  await world(page, false)
  await page.goto('/about/?motion=off')
  const dialog = await open(page)
  await dialog.getByRole('button', { name: 'Follow sandwich' }).click()
  const login = page.getByRole('dialog', { name: 'sign in' })
  await expect(login).toBeVisible()
  await login
    .getByText(/browser extension/i)
    .first()
    .click()
  await expect(page.getByRole('button', { name: 'account, Rowan' })).toBeVisible()
  await expect(login).toBeHidden()
  await expect(dialog).toBeVisible()
  const follow = dialog.getByRole('button', { name: 'Follow sandwich' })
  await expect(follow).toBeEnabled({ timeout: 15000 })
  expect(sent).toEqual([])
  await follow.click()
  await expect(dialog.getByRole('button', { name: 'Following sandwich' })).toBeDisabled()
  expect(sent).toHaveLength(1)
  const [contacts] = [...publications.values()]
  expect(contacts).toMatchObject({ kind: 3 })
  expect(contacts!.tags).toHaveLength(13)
  expect(contacts!.tags.at(-1)).toEqual(['p', SANDWICH])
  await expect(dialog.getByRole('button', { name: 'Follow nostr.watch' })).toBeEnabled()
  await fits(page)
})
