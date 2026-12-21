import { expect, test } from '@playwright/test'
import { startMockRelay, type MockRelay } from './helpers/mock-relay'

// Home (mockups home.html): the live strip takes new NIP-66 reports from the live relays and pauses; the relay
// presets open the relays table with that preset. A test build honours ?nw-test-relay (a loopback mock relay).
let relay: MockRelay
test.beforeEach(async () => {
  relay = await startMockRelay()
})
test.afterEach(async () => {
  await relay.close()
})
const now = () => Math.floor(Date.now() / 1000)

test('the live strip shows the snapshot’s newest reports, takes each new report on top, and pauses', async ({
  page,
}) => {
  // the strip reads the chosen monitors only: learn the mock monitor's key from a back-dated report (never replayed to
  // the live subscription, which starts now) and choose it, as the /monitors/ use column does
  const monitor = relay.push30166('wss://probe.example/', { open: 1, read: 1, write: 1 }, now() - 3600).pubkey
  await page.addInitScript((pk) => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('nw.prefs.v1', JSON.stringify({ 'monitors.selected': [pk] }))
      sessionStorage.setItem('seeded', '1')
    }
  }, monitor)
  await page.goto(`/?nw-test-relay=${encodeURIComponent(relay.url)}`)
  const strip = page.locator('[data-home-live]')
  const rows = strip.locator('.livefeed > .ev')
  // the build's rows: six real reports from the snapshot, each a relay link
  await expect(rows).toHaveCount(6)
  await expect(rows.locator('[data-add-relay]')).toHaveCount(6)
  await expect(rows.first().locator('a.host')).toHaveAttribute('href', /^\/relays\/wss?\//)
  await expect(rows.first()).toContainText(/^\d\d:\d\d:\d\d/)
  // layout boxes (offsets, which the enter animation's transforms don't touch): the strip and the row below it
  const layout = () =>
    page.evaluate(() =>
      ['[data-home-live]', 'main .entries'].map((sel) => {
        const el = document.querySelector<HTMLElement>(sel)!
        return [el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight]
      }),
    )
  const box = await layout()

  await expect(strip).toHaveAttribute('data-live-ready', 'on')
  await relay.subscribed(30166)
  const t = now()
  relay.push30166('wss://live-one.example/', { open: 123, read: 40, write: 50 }, t)
  await expect(rows.first().locator('a.host')).toHaveText('live-one.example')
  await expect(rows.first().locator('a.host')).toHaveAttribute('href', '/relays/wss/live-one.example/')
  await expect(rows.first()).toContainText('123 ms')
  await expect(rows.first().locator('.state')).toHaveText('online')
  await expect(rows).toHaveCount(6)
  // rows are rewritten in place: the strip doesn't grow or move
  expect(await layout()).toEqual(box)

  const pause = strip.getByRole('button', { name: 'pause' })
  await pause.click()
  const resume = strip.getByRole('button', { name: 'resume' })
  await expect(resume).toHaveAttribute('aria-pressed', 'true')
  relay.push30166('wss://while-paused.example/', { open: 1, read: 1, write: 1 }, t + 1)
  await page.waitForTimeout(800)
  await expect(rows.first().locator('a.host')).toHaveText('live-one.example')
  await resume.click()
  await expect(pause).toHaveAttribute('aria-pressed', 'false')
  relay.push30166('wss://after-resume.example/', { open: 9, read: 1, write: 1 }, t + 2)
  await expect(rows.first().locator('a.host')).toHaveText('after-resume.example')
  await expect(rows.nth(1).locator('a.host')).toHaveText('live-one.example')
  await expect(rows.first().locator('[data-add-relay]')).toHaveAttribute(
    'data-add-relay',
    'wss://after-resume.example',
  )
  await expect(rows.nth(1).locator('[data-add-relay]')).toHaveAccessibleName(
    'add wss://live-one.example to a list',
  )
  await expect(rows.nth(1).locator('[data-add-favorites]')).toHaveAccessibleName(
    'add wss://live-one.example to favorites',
  )
  await expect(rows.nth(1).locator('[data-relay-lists]')).toHaveAttribute(
    'data-relay-lists',
    'wss://live-one.example',
  )
})

test('a relay preset opens the relays table with that preset applied', async ({ page }) => {
  await page.goto('/')
  const chips = page.locator('.preset-block .chips .chip')
  await expect(chips.locator('.preset-name')).toHaveText([
    'online',
    'all',
    'fast',
    'community · nip-29',
    'paid',
    'auth · nip-42',
    'search · nip-50',
    'tor',
    'fips',
    'i2p',
  ])
  await chips.filter({ hasText: 'fast' }).click()
  await page.waitForURL(/\/relays\/\?preset=fast$/)
  await expect(
    page.getByRole('group', { name: 'presets' }).getByRole('button', { name: 'fast' }),
  ).toHaveAttribute('aria-pressed', 'true')
})

test('the entry cards open their sections', async ({ page }) => {
  await page.goto('/')
  const entries = page.locator('main .entries > a.entry')
  await expect(entries).toHaveCount(4)
  await expect(entries.locator('svg.glyph')).toHaveCount(4)
  await entries.filter({ hasText: 'operators' }).click()
  await page.waitForURL('**/operators/')
})

test('recent changes is the open tab, and top movers is one click or arrow key away', async ({ page }) => {
  await page.goto(`/?nw-test-relay=${encodeURIComponent(relay.url)}`)
  const changes = page.getByRole('tab', { name: 'recent changes' })
  const movers = page.getByRole('tab', { name: 'top movers' })
  await expect(changes).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('#movers')).toBeHidden()
  // the fixture's checks with changes (scripts/fixtures-changes.ts): three relays changed; nostr.now's document only
  // failed to load once, and search.nos.today rolled its upgrade back
  const rows = page.getByRole('tabpanel', { name: 'recent changes' }).locator('a.change')
  await expect(rows).toHaveCount(3)
  await expect(rows.first()).toContainText('plebchain.club')
  await expect(rows.first()).toContainText('version 0.7.1.0340 → 0.7.1.0344')
  await expect(rows.first()).toHaveAttribute('href', '/relays/wss/plebchain.club/')
  await expect(page.locator('#changes')).not.toContainText(/nostr\.now|search\.nos\.today/)
  // ages follow the visitor's time style, like the rest of the site
  const when = rows.first().locator('time')
  await expect(when).toHaveAttribute('datetime', '2026-12-17T08:39:04.000Z')
  await page.evaluate(() => (document.documentElement.dataset.time = 'utc'))
  await expect(when).toHaveText('2026-12-17 08:39 utc')
  await page.evaluate(() => (document.documentElement.dataset.time = 'relative'))

  const height = () => page.locator('.panel:has(#changes)').evaluate((el: HTMLElement) => el.offsetHeight)
  const before = await height()
  await movers.click()
  await expect(page.getByRole('tabpanel', { name: 'top movers' })).toBeVisible()
  await expect(page.locator('#changes')).toBeHidden()
  await expect(page.locator('[data-tab-note="movers"]')).toBeVisible()
  await expect(page.locator('[data-tab-note="changes"]')).toBeHidden()
  expect(await height()).toBe(before)

  await movers.press('ArrowLeft')
  await expect(changes).toBeFocused()
  await expect(page.locator('#changes')).toBeVisible()
  await expect(page.locator('#movers')).toBeHidden()
})

test('recent changes follow the monitors live, from the checks that carry a change', async ({ page }) => {
  const check = (url: string, ago: number, ...tags: string[][]) =>
    relay.publish({
      kind: 1066,
      created_at: now() - ago,
      tags: [['r', url], ...tags, ['client', '@nostrwatch/relaymon']],
    })
  // stored before the visit: two steps of one upgrade, and an ordinary check
  const { pubkey } = check('wss://up.example/', 7200, ['C', 'version', '1.0', '1.1'])
  check('wss://up.example/', 3600, ['C', 'version', '1.1', '1.2'], ['C', 'nips', '[1,9]', '[1,42]'])
  check('wss://quiet.example/', 60, ['version', '9'])
  await page.addInitScript(
    (pk) => localStorage.setItem('nw.prefs.v1', JSON.stringify({ 'monitors.selected': [pk] })),
    pubkey,
  )
  await page.goto(`/?nw-test-relay=${encodeURIComponent(relay.url)}`)
  const rows = page.locator('#changes a.change')
  // the fixture's rows are older than a day by now, so only what the relay holds is left
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toHaveAttribute('href', '/relays/wss/up.example/')
  await expect(rows.first()).toContainText('version 1.0 → 1.2')
  await expect(rows.first()).toContainText('nips +42 −9')
  await expect(page.locator('#changes [data-add-relay]')).toHaveAttribute(
    'data-add-relay',
    'wss://up.example',
  )

  check('wss://new.example/', 1, ['C', 'self', '', 'a'.repeat(64)])
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toContainText('self key aaaaaaaa…aaaa added')

  // rolled back: nothing changed over the day
  check('wss://new.example/', 0, ['C', 'self', 'a'.repeat(64), ''])
  await expect(rows).toHaveCount(1)
  await expect(page.locator('#changes')).not.toContainText('quiet.example')
})
