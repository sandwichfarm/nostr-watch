import { expect, test, type Page } from '@playwright/test'
import { newKey, startMockRelay, type MockRelay } from './helpers/mock-relay'

// /monitors/ (QOL item 6): rows are ordered once (in use, then activity) and never move under the visitor. Live
// results restyle rows in place; monitors found later wait while the pointer or focus is in the table and are then
// appended below the rows already shown. A mock NIP-66 relay (test build, ?nw-test-relay) announces new monitors.

let relay: MockRelay
test.beforeEach(async () => {
  relay = await startMockRelay()
})
test.afterEach(async () => {
  await relay.close()
})

const now = () => Math.floor(Date.now() / 1000)
const rowsOf = (page: Page) => page.getByTestId('monitors-scroll').locator('tbody tr[data-pubkey]')
const order = (page: Page) =>
  rowsOf(page).evaluateAll((trs) => trs.map((t) => (t as HTMLElement).dataset.pubkey!))
const open = async (page: Page) => {
  // motion off: row positions are measured, so no enter animation may still be moving them
  await page.goto(`/monitors/?motion=off&nw-test-relay=${encodeURIComponent(relay.url)}`)
  await expect(page.locator('[data-static-table="monitors"]')).toHaveCount(0)
  await expect(page.locator('[data-monitors-live="on"]')).toHaveCount(1, { timeout: 15_000 })
}
/** a monitor announced (10166) and reporting (30166) now, from a new key */
const announce = (name = 'x') => {
  const sk = newKey()
  const at = now()
  const a = relay.publish(
    {
      kind: 10166,
      created_at: at,
      tags: [
        ['frequency', '3600'],
        ['c', 'open'],
        ['n', 'clearnet'],
      ],
    },
    sk,
  )
  relay.publish({ kind: 30166, created_at: at, tags: [['d', `wss://${name}.example/`]] }, sk)
  return a.pubkey
}
const yOf = async (page: Page, pk: string) => (await page.locator(`tr[data-pubkey="${pk}"]`).boundingBox())!.y

test('sorted once: monitors in use first, then by activity; ticking, counting and live data never re-sort', async ({
  page,
}) => {
  await open(page)
  const kinds = await rowsOf(page).evaluateAll((trs) => trs.map((t) => (t as HTMLElement).dataset.kind))
  // in use first, then the active ones; "hide inactive" is on by default, so no unused inactive rows
  const nUsed = kinds.findIndex((k) => k !== 'used') < 0 ? kinds.length : kinds.findIndex((k) => k !== 'used')
  expect(nUsed).toBeGreaterThan(0)
  expect(kinds.slice(nUsed).every((k) => k !== 'used')).toBe(true)
  expect(kinds).not.toContain('inactive')
  await expect(page.getByLabel('hide inactive')).toBeChecked()

  // show every monitor: one more re-order, the visitor's own
  await page.getByLabel('hide inactive').uncheck()
  await expect(rowsOf(page).locator('xpath=self::*[@data-kind="inactive"]').first()).toBeVisible()
  const before = await order(page)

  // tick an unused monitor: it is used now (and counted), but stays where it is
  const pk = (await rowsOf(page)
    .locator('xpath=self::*[@data-kind!="used"]')
    .first()
    .getAttribute('data-pubkey'))!
  const row = page.locator(`tr[data-pubkey="${pk}"]`)
  const y0 = await yOf(page, pk)
  await row.getByRole('checkbox').check()
  await expect(row).toHaveAttribute('data-kind', 'used')
  await expect(page.locator('.mode-note')).toContainText('your choice')
  expect(await yOf(page, pk)).toBe(y0)
  // the status bar's monitors-in-use count follows the choice
  await expect(page.locator('.statusbar [data-mon-seg]')).toHaveAttribute('title', /monitors in use: \d+/)
  const inUse = Number(await page.locator('[data-in-use]').textContent())
  await expect(page.locator('.statusbar [data-mon-n]')).toHaveText(new RegExp(`/${inUse}$`))

  // a `?` count: asked live, still no movement
  const q = page.locator('button.mon-q').first()
  if (await q.count()) {
    await q.click()
    await expect.poll(async () => (await order(page)).join()).toBe(before.join())
  }

  // a new monitor announced live is appended below, never between existing rows
  const fresh = announce('stable')
  await page.mouse.move(5, 5) // the pointer is outside the table
  await expect(page.locator(`tr[data-pubkey="${fresh}"]`)).toHaveAttribute('data-new', '')
  const after = await order(page)
  expect(after.slice(0, before.length)).toEqual(before)
  expect(after.at(-1)).toBe(fresh)

  // reload: the choice holds, and the order is taken again once (the ticked monitor is now with the ones in use)
  await page.reload()
  await expect(page.locator('[data-static-table="monitors"]')).toHaveCount(0)
  const kinds2 = await rowsOf(page).evaluateAll((trs) => trs.map((t) => (t as HTMLElement).dataset.kind))
  expect(kinds2.indexOf('used')).toBe(0)
  expect(kinds2.lastIndexOf('used')).toBeLessThan(kinds2.findIndex((k) => k !== 'used'))
})

test('new monitors wait while the pointer is over the table or focus is in it, then go below the others', async ({
  page,
}) => {
  await open(page)
  const before = await order(page)
  expect(before.length).toBeGreaterThan(2)

  // pointer over the third row: a monitor announced now waits, and nothing under the pointer moves
  const hovered = before[2]!
  await page.locator(`tr[data-pubkey="${hovered}"]`).hover()
  const y0 = await yOf(page, hovered)
  const headH = async () => (await page.locator('.app-head').boundingBox())!.height
  const h0 = await headH()
  const a = announce('hover')
  await expect(page.locator('.mon-waiting')).toHaveText(/1 new monitor found/)
  // the note fits the head's existing line: the page under it doesn't move
  expect(await headH()).toBe(h0)
  await page.waitForTimeout(500)
  expect(await page.locator(`tr[data-pubkey="${a}"]`).count()).toBe(0)
  expect(await yOf(page, hovered)).toBe(y0)
  expect(await order(page)).toEqual(before)

  // the pointer leaves: it is appended last, marked new; every earlier row keeps its place
  await page.getByRole('heading', { name: 'monitors' }).hover()
  await expect(page.locator(`tr[data-pubkey="${a}"]`)).toHaveAttribute('data-new', '')
  await expect(page.locator('.mon-waiting')).toHaveCount(0)
  const mid = await order(page)
  expect(mid).toEqual([...before, a])
  expect(await yOf(page, hovered)).toBe(y0)

  // keyboard focus in the table holds the next one back the same way
  const focused = before[1]!
  await page.locator(`tr[data-pubkey="${focused}"] input[type=checkbox]`).focus()
  const fy = await yOf(page, focused)
  const b = announce('focus')
  await expect(page.locator('.mon-waiting')).toHaveText(/1 new monitor found/)
  expect(await order(page)).toEqual(mid)
  expect(await yOf(page, focused)).toBe(fy)
  await page.getByRole('button', { name: /^filter/ }).focus()
  await expect(page.locator(`tr[data-pubkey="${b}"]`)).toHaveAttribute('data-new', '')
  expect(await order(page)).toEqual([...mid, b])
})

test('plain language, the use control on the left, and ? for counts not known yet', async ({ page }) => {
  await open(page)
  const body = await page.locator('.monitors-host').innerText()
  expect(body).not.toMatch(/not in the build|live only|build parameters|in window/i)
  await expect(page.getByTestId('monitors-scroll').locator('thead th').first()).toHaveText('use')
  await page.getByLabel('hide inactive').uncheck()
  // an unused monitor the build didn't count shows ?, never 0
  const unknown = page.locator('tr[data-kind="inactive"] .mon-count').first()
  await expect(unknown.getByRole('button', { name: /count the relays/ })).toHaveText('?')
})
