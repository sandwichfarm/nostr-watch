import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { newKey, startMockRelay, type MockRelay } from './helpers/mock-relay'

// A repository on nostr catches its software pages up in the browser: a mock relay holds the maintainer's state
// event (kind 30618). The fixture's ditto-relay ends at v2.5.1 while a relay reports 2.5.2, and its maintainer is
// the key below. Needs the test build (?nw-test-relay).
const MAINTAINER = new Uint8Array(32).fill(7)
const git = JSON.parse(readFileSync('fixtures/software-git.fixture.json', 'utf8')).families[
  'ditto-relay'
] as {
  head: { sha: string; at: number }
  tags: { name: string; sha: string }[]
}
const V252 = '8d0dff52a644dfedd8ca503fa101d38ba87ed7ff'
const HEAD = 'b0c58b539b2e2aadd21fa3e58af19f8890cbaa18'
const state = (created_at: number, tags: string[][] = [], head = HEAD) => ({
  kind: 30618,
  created_at,
  tags: [
    ['d', 'ditto-relay'],
    ...git.tags.map((t) => [`refs/tags/${t.name}`, t.sha]),
    ...tags,
    ['HEAD', 'ref: refs/heads/main'],
    ['refs/heads/main', head],
  ],
})
const v252 = [
  ['refs/tags/v2.5.2', 'd990c4bbae28c067981d9d0c2d5e24e5247bb018'],
  ['refs/tags/v2.5.2^{}', V252],
]
const later = git.head.at + 5 * 86400

let relay: MockRelay
test.beforeEach(async () => void (relay = await startMockRelay()))
test.afterEach(async () => relay.close())

const open = (page: Page, path: string, motion = 'off') =>
  page.goto(`${path}?motion=${motion}&nw-test-relay=${encodeURIComponent(relay.url)}`)
const line = (page: Page) => page.locator('[data-git-live]')

test('a later state brings the page its new release and head', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  relay.publish(state(later, v252), MAINTAINER)
  await open(page, '/software/ditto-relay/git/')
  await expect(line(page)).toContainText(
    'v2.5.2 and a newer head commit were published after this page was last updated',
  )
  await expect(page.locator('[data-git-vital="latest"] .px-kpi')).toHaveText('v2.5.2')
  const first = page.locator('[data-git="releases"] tr').first()
  await expect(first).toContainText('v2.5.2')
  await expect(first.locator('.git-new')).toBeVisible()
  await expect(first.locator('td').nth(3)).toHaveText('1')
  await expect(page.locator('[data-git="untraced"]')).toContainText('Every reported version matches')
  await expect(page.locator('.tick.fresh text')).toHaveText('v2.5.2')
  await expect(page.locator('[data-git="commits"] li').first()).toContainText(HEAD.slice(0, 7))

  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([])

  // the family page, by a soft navigation: the same news in its summary
  await page
    .getByRole('navigation', { name: 'breadcrumb' })
    .getByRole('link', { name: 'ditto-relay' })
    .click()
  await expect(page.locator('.git-summary [data-git="latest"]')).toContainText('v2.5.2')
  await expect(page.locator('.git-summary .git-fresh')).toBeVisible()
  expect(errors).toEqual([])
})

test('news that arrives during the page’s entrance stays', async ({ page }) => {
  relay.publish(state(later, v252), MAINTAINER)
  await open(page, '/software/ditto-relay/git/', 'full')
  await expect(line(page)).toBeVisible()
  await page.waitForTimeout(2500) // the entrance is over
  await expect(page.locator('[data-git-vital="latest"] .px-kpi')).toHaveText('v2.5.2')
  for (const q of ['.git-fresh', '[data-git-vital="latest"]', '[data-git="releases"] tr', '.tick.fresh'])
    expect(
      await page
        .locator(q)
        .first()
        .evaluate((el) => {
          let o = 1
          for (let e: Element | null = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity)
          return o
        }),
      q,
    ).toBe(1)
})

test('an older state, or one signed by someone else, changes nothing', async ({ page }) => {
  relay.publish(state(git.head.at, v252), MAINTAINER)
  relay.publish(state(later, v252), newKey())
  await open(page, '/software/ditto-relay/git/')
  await relay.subscribed(30618)
  await page.waitForTimeout(2500) // past the read's own grace for a slower relay
  await expect(line(page)).toBeHidden()
  await expect(page.locator('[data-git-vital="latest"] .px-kpi')).toHaveText('v2.5.1')
  await expect(page.locator('.git-new')).toHaveCount(0)
  await expect(page.locator('[data-git="untraced"]')).toContainText('2.5.2')
})

test('pages of other repositories don’t load it', async ({ page }) => {
  const scripts: string[] = []
  page.on('request', (r) => scripts.push(r.url()))
  await open(page, '/software/strfry/git/')
  await page.waitForLoadState('networkidle')
  await expect(line(page)).toHaveCount(0)
  expect(scripts.filter((u) => /git-live/.test(u))).toEqual([])
})
