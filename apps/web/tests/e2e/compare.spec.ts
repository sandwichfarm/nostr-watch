// Relay comparison: from the table's selection to /compare/ and back, then the page on its own.
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { finalizeEvent, generateSecretKey, type NostrEvent } from 'applesauce-core/helpers'
import { probeFixture } from './helpers/account'

const LIVE = 'unlisted-relay.example'
const HIDDEN = /snapshot|fallback|prerendered/i
const A = 'cfrelay.haorendashutest.workers.dev'
const B = 'snowflare.cc'
const table = (page: Page) => page.locator('[data-compare-table]')
const field = (page: Page, key: string) => table(page).locator(`tr[data-field="${key}"]`)
const ready = (page: Page) => expect(page.locator('[data-compare="ready"]')).toBeVisible({ timeout: 30_000 })

/** Nothing leaves the machine: relay sockets answer from `events`, other hosts are refused. */
async function offline(page: Page, events: NostrEvent[] = [], delay = 0) {
  await page.route(
    (u) => u.hostname !== '127.0.0.1',
    (r) => r.abort(),
  )
  await page.routeWebSocket(/.*/, (ws) => {
    ws.onMessage((raw) => {
      const [type, id, ...filters] = JSON.parse(String(raw)) as [string, string, ...{ kinds?: number[] }[]]
      if (type !== 'REQ') return
      setTimeout(() => {
        for (const e of events)
          if (filters.some((f) => f.kinds?.includes(e.kind))) ws.send(JSON.stringify(['EVENT', id, e]))
        ws.send(JSON.stringify(['EOSE', id]))
      }, delay)
    })
  })
}

function reported(): NostrEvent[] {
  const sk = generateSecretKey()
  const now = Math.floor(Date.now() / 1000)
  const sign = (kind: number, at: number, tags: string[][]) =>
    finalizeEvent({ kind, created_at: at, content: '', tags }, sk)
  return [
    sign(10166, now - 90, [['frequency', '3600']]),
    sign(30166, now - 60, [
      ['d', `wss://${LIVE}/`],
      ['rtt-open', '123'],
      ['N', '1'],
      ['N', '77'],
      ['s', 'git+https://github.com/hoytech/strfry.git'],
    ]),
    ...[5, 4, 3, 2, 1].map((h) =>
      sign(1066, now - h * 3600, [
        ['r', `wss://${LIVE}/`],
        ['rtt-open', String(100 + h)],
      ]),
    ),
  ]
}

test('select, compare, and Back to the same filter and selection', async ({ page }) => {
  await offline(page)
  await page.goto('/relays/')
  await page.getByRole('searchbox', { name: 'search relays' }).fill('workers.dev')
  await expect(page).toHaveURL(/q=workers/)
  const boxes = page.locator('[data-testid="relays-scroll"] tbody tr[data-url] td.chk input')
  const bar = page.locator('.compare-bar')
  await boxes.nth(0).check()
  await expect(bar.getByRole('button', { name: 'compare' })).toBeDisabled()
  await expect(bar).toContainText('1 selected (max 4) · select one more to compare')
  await boxes.nth(1).check()
  const filtered = page.url()
  await bar.getByRole('link', { name: 'compare' }).click()

  await page.waitForURL(/\/compare\/\?r=wss\/[^&%]+&r=wss\/[^&%]+$/)
  await expect(page.getByRole('heading', { level: 1, name: 'compare relays' })).toBeVisible()
  await expect(table(page).locator('thead th')).toHaveCount(2)
  await ready(page)

  await page.goBack()
  await expect(page).toHaveURL(filtered)
  await expect(bar).toContainText('2 selected')
  await expect(boxes.nth(0)).toBeChecked()
  // cleared, then left and come back to: it stays cleared
  await bar.getByRole('button', { name: 'clear' }).click()
  await page.reload()
  await expect(boxes.first()).toBeVisible()
  await expect(bar).toBeHidden()
})

test('values side by side, with differences in words', async ({ page }) => {
  await offline(page)
  await page.goto(`/compare/?r=wss/${A}&r=wss/${B}`)
  await ready(page)
  await expect(page).toHaveTitle(new RegExp(`compare ${A} vs ${B} · `))
  await expect(field(page, 'open').locator('td').nth(0)).toContainText('87 ms')
  await expect(field(page, 'open').locator('td').nth(0)).toContainText('fastest')
  await expect(field(page, 'open').locator('td').nth(1)).toHaveText('318 ms')
  await expect(field(page, 'software').locator('th')).toContainText('differs')
  await expect(field(page, 'country').locator('th')).toContainText('same')
  await expect(field(page, 'nips').locator('td').nth(0)).toContainText(/lacks\s*46/)
  await expect(field(page, 'nips').locator('td').nth(1)).toContainText(/also has\s*46/)
  // nobody publishes history for these: a dash, and no chart row
  await expect(field(page, 'uptime').locator('td')).toHaveText(['—', '—'])
  await expect(field(page, 'readings')).toHaveCount(0)
  expect(await page.locator('main').innerText()).not.toMatch(HIDDEN)
})

test('list actions and existing local observations belong to the exact compared relay', async ({ page }) => {
  await offline(page)
  const { workers } = await probeFixture(page)
  const urls = [`wss://${A}`, 'wss://nobody.example', 'wss://nobody.example/inbox']
  await page.addInitScript(([root, , inbox]) => {
    const result = { at: Date.now(), open: 5, read: null, events: null }
    sessionStorage.setItem(
      'nw.local-tests.v1',
      JSON.stringify([
        { ...result, url: root, outcome: 'restricted' },
        { ...result, url: inbox, outcome: 'online', read: 11 },
      ]),
    )
  }, urls)
  await page.goto(`/compare/?r=wss/${A}&r=wss/nobody.example&r=wss/nobody.example/inbox&motion=off`)
  await ready(page)
  const buttons = table(page).locator('thead [data-add-relay]')
  await expect(buttons).toHaveCount(urls.length)
  for (const [i, url] of urls.entries()) await expect(buttons.nth(i)).toHaveAttribute('data-add-relay', url)

  const states = field(page, 'state').locator('td')
  await expect(states.nth(0)).toContainText('checked by local tests · restricted')
  await expect(states.nth(0).getByRole('link', { name: 'local tests' })).toHaveAttribute(
    'href',
    '/monitors/local/',
  )
  await expect(states.nth(1).locator('[data-local-result]')).toHaveCount(0)
  await expect(states.nth(2)).toContainText('no published state')
  await expect(states.nth(2)).toContainText('checked by local tests · online')
  await expect(field(page, 'open').locator('td').first()).toContainText('87 ms')
  await expect(field(page, 'open').locator('td').last()).toHaveText('—')
  await expect(page.getByRole('dialog', { name: 'Allow local probes?' })).toBeHidden()
  expect(workers).toEqual([])
  await buttons.first().click()
  await expect(page.getByRole('dialog').getByText('Read-only', { exact: true })).toBeVisible()
})

test('a relay the table lacks is looked up live; one nobody reports is not found', async ({ page }) => {
  await offline(page, reported(), 300)
  await page.goto(`/compare/?r=wss/${LIVE}&r=wss/nobody.example&r=wss/${B}`)
  await expect(table(page).getByText('loading…').first()).toBeVisible()
  await ready(page)
  const state = field(page, 'state').locator('td')
  await expect(state.nth(0)).toHaveText('online')
  await expect(state.nth(1)).toContainText('not found')
  await expect(field(page, 'open').locator('td').nth(0)).toContainText('123 ms')
  await expect(field(page, 'open').locator('td').nth(1)).toHaveText('—')
  await expect(field(page, 'read').locator('td').nth(0)).toHaveText('—')
  await expect(field(page, 'readings').locator('svg')).toHaveCount(1)
  await expect(field(page, 'readings').locator('td').nth(0)).toContainText('101 ms to 105 ms')
  expect(await page.locator('main').innerText()).not.toMatch(HIDDEN)
})

test('the address: private, invalid, repeated and extra relays are left out and never shown', async ({
  page,
}) => {
  await offline(page)
  const bad = ['ws/127.0.0.1:9999', encodeURIComponent('<b>zzraw</b>'), `wss/${A}`, `wss/${A.toUpperCase()}`]
  const more = ['a.example', 'b.example', 'c.example', 'd.example'].map((h) => `wss/${h}`)
  await page.goto(`/compare/?${[...bad, ...more].map((r) => `r=${r}`).join('&')}`)
  await expect(table(page).locator('thead th')).toHaveCount(4)
  const main = page.locator('main')
  await expect(main).toContainText("1 address isn't a valid relay address")
  await expect(main).toContainText('1 local or private relay is never looked up')
  await expect(main).toContainText('1 more than the 4')
  expect(await main.innerText()).not.toMatch(/zzraw|127\.0\.0\.1/)
  expect(page.url()).not.toMatch(/zzraw|9999/)
  await expect(page.getByRole('textbox', { name: 'relay to add' })).toHaveCount(0)
})

test('empty, then relays added and removed by keyboard', async ({ page }) => {
  await offline(page)
  await page.goto('/compare/')
  await expect(page.locator('[data-compare-empty]')).toContainText('no relays to compare yet')
  const add = page.getByRole('textbox', { name: 'relay to add' })
  await add.fill('ws://192.168.0.1')
  await add.press('Enter')
  await expect(page.getByRole('alert').filter({ hasText: 'not looked up' })).toBeVisible()
  await add.fill('snowf')
  await expect(page.getByRole('group', { name: 'matching relays' }).getByRole('button')).toHaveText([B])
  await add.press('Enter')
  await expect(table(page).locator('thead th')).toHaveCount(1)
  await add.fill(A)
  await add.press('Enter')
  await expect(page).toHaveURL(new RegExp(`\\?r=wss/${B}&r=wss/${A}$`))
  await page.getByRole('button', { name: `remove ${B}` }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: `remove ${A}` })).toBeFocused()
  await expect(page).toHaveURL(new RegExp(`\\?r=wss/${A}$`))
})

test('phone: the table scrolls and the field names stay', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await offline(page, reported())
  // motion off: the entrance moves the whole table sideways, which would count as the names moving
  await page.goto(`/compare/?r=wss/${A}&r=wss/${B}&r=wss/${LIVE}&motion=off`)
  await ready(page)
  const name = field(page, 'open').locator('th')
  const before = (await name.boundingBox())!.x
  await table(page).focus()
  await table(page).evaluate((el) => (el.scrollLeft = 200))
  expect(await table(page).evaluate((el) => el.scrollLeft)).toBe(200)
  expect(Math.abs((await name.boundingBox())!.x - before)).toBeLessThan(2)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

for (const scheme of ['dark', 'light'] as const)
  test(`axe: a comparison with relays, ${scheme}`, async ({ page }) => {
    await offline(page, reported())
    await page.goto(`/compare/?r=wss/${A}&r=wss/${LIVE}&r=wss/nobody.example&scheme=${scheme}&motion=off`)
    await ready(page)
    await expect(page.locator('html')).toHaveAttribute('data-scheme', scheme)
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze()
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual(
      [],
    )
  })
