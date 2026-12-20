import { expect, test, type Locator } from '@playwright/test'
import { useRelaySnapshot } from './helpers/snapshot'

test.beforeEach(useRelaySnapshot)

const DOCS = [
  { name: 'guide', href: 'https://docs.nostr.watch/guide/', title: 'user guide' },
  { name: 'developer docs', href: 'https://docs.nostr.watch/dev/', title: 'developer docs' },
  { name: 'protocol', href: 'https://docs.nostr.watch/protocol/', title: 'NIP-66 protocol docs' },
]

async function expectDocs(scope: Locator) {
  for (const d of DOCS) {
    const link = scope.getByRole('link', { name: new RegExp(`^${d.name}`) })
    await expect(link).toBeVisible()
    await expect(link).toHaveAttribute('href', d.href)
    await expect(link).toHaveAttribute('title', d.title)
    // like the github link: a new tab, no opener
    await expect(link).toHaveAttribute('target', '_blank')
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  }
}

test('the status bar links the guide, developer and protocol docs on desktop', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?motion=off')
  const bar = page.getByRole('contentinfo', { name: 'data status' })
  const seg = bar.locator('.seg.docs')
  await expectDocs(seg)
  await expect(seg.getByRole('link', { name: 'developer docs' })).toHaveText('</>')
  // the docs sit just before the ⋯ menu, and the bar still fits on one line
  await expect(bar.locator('.seg.docs + details.menu')).toHaveCount(1)
  expect(await bar.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  // the menu copies are for narrow screens only
  await bar.locator('details.menu summary').click()
  await expect(bar.locator('.menu-pop .docs-sm')).toBeHidden()
})

test('between 840 and 1080 px the docs move into the ⋯ menu with the twins', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 800 })
  await page.goto('/relays/?motion=off')
  const bar = page.getByRole('contentinfo', { name: 'data status' })
  await expect(bar.locator('.seg.docs')).toBeHidden()
  await bar.locator('details.menu summary').click()
  await expectDocs(bar.locator('.menu-pop .docs-sm'))
})

for (const path of ['/', '/lists/']) {
  test(`at 375 px the ⋯ menu carries the docs links (${path})`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto(`${path}?motion=off`)
    const bar = page.getByRole('contentinfo', { name: 'data status' })
    await expect(bar.locator('.seg.docs')).toBeHidden()
    await bar.locator('details.menu summary').click()
    const menu = bar.locator('.menu-pop')
    await expectDocs(menu.locator('.docs-sm'))
    await expect(menu.getByRole('link', { name: 'developer docs' })).toHaveText('</> ↗')
  })
}
