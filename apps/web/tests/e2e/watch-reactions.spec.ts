import { expect, test, type Page } from '@playwright/test'
import { finalizeEvent, verifyEvent } from 'nostr-tools/pure'
import { accountFixture } from './helpers/account'
import { newKey, startMockRelay, type MockRelay } from './helpers/mock-relay'

const liveUrl = 'https://nostr.watch/live/'
const image = 'https://emoji.example/party.png'
const defaultNames = ['Heart', 'Thumbs up', 'Celebrate', 'Rocket', 'Chart up', 'Chart down']
const now = () => Math.floor(Date.now() / 1000)
const tagsFor = (url = liveUrl) => [
  ['k', 'web'],
  ['i', url],
]

// No HTTP or WebSocket traffic to the public network. The signed-in fixture
// supplies its own API and relay handlers after these routes are installed.
test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\//, (route) =>
    new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
  )
  await page.routeWebSocket(/^wss?:\/\//, (socket) => {
    if (new URL(socket.url()).hostname === '127.0.0.1') socket.connectToServer()
    else socket.close()
  })
  await page.route('https://emoji.example/**', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="14" fill="gold"/></svg>',
    }),
  )
})

async function openGuest(page: Page, relay: MockRelay) {
  await page.goto(`/live/?nw-test-relay=${encodeURIComponent(relay.url)}`)
  await expect(page.locator('footer #react')).toHaveAttribute('aria-disabled', 'true')
  await expect(page.getByRole('button', { name: 'Choose reaction' })).toBeDisabled()
  await relay.subscribed(17)
}

async function visuals(page: Page) {
  await expect(page.locator('#react')).toBeVisible()
  await page.keyboard.press('p')
  const drawer = page.getByRole('dialog', { name: 'Live preferences' })
  await drawer.getByRole('button', { name: 'Visuals' }).click()
  return {
    show: drawer.getByRole('button', { name: 'Show live reactions' }),
    custom: drawer.getByRole('button', { name: 'Custom emoji' }),
    async done() {
      await drawer.getByRole('button', { name: 'Done' }).click()
      await expect(drawer).toHaveCount(0)
    },
  }
}

async function signInFromLive(page: Page) {
  await expect(page.locator('#react')).toHaveAttribute('aria-disabled', 'true')
  await page.locator('#live-account').click()
  const dialog = page.getByRole('dialog', { name: /sign in/i })
  await dialog.getByText('Browser extension', { exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(page.locator('#react')).toHaveAttribute('aria-disabled', 'false')
}

async function expectDefaults(page: Page) {
  const defaults = page.locator('#reaction-picker .defaults').getByRole('button')
  await expect(defaults).toHaveCount(defaultNames.length)
  for (const [i, name] of defaultNames.entries()) await expect(defaults.nth(i)).toHaveAccessibleName(name)
}

test('guests see verified reactions to both Live URL forms rise from the footer and disappear', async ({
  page,
}) => {
  const relay = await startMockRelay()
  try {
    const at = now()
    await page.clock.setFixedTime(at * 1000)
    relay.store({
      ...finalizeEvent({ kind: 17, created_at: at, content: '🔥', tags: tagsFor() }, newKey()),
      sig: '0'.repeat(128),
    })
    relay.publish({ kind: 17, created_at: at - 60, content: '😀', tags: tagsFor() })
    await openGuest(page, relay)
    await page.locator('#react').hover()
    await expect(page.getByRole('tooltip', { name: 'Sign in to react' })).toBeVisible()
    await page.getByRole('button', { name: 'Choose reaction' }).hover()
    await expect(page.getByRole('tooltip', { name: 'Sign in to react' })).toBeVisible()
    await expect(page.locator('#reaction-picker')).toHaveCount(0)
    const bubbles = page.locator('.live-reaction')
    relay.publish({ kind: 17, created_at: at, content: '👎', tags: tagsFor('https://nostr.watch/relays/') })
    relay.publish({ kind: 17, created_at: at + 60, content: '💥', tags: tagsFor() })
    relay.publish({ kind: 17, created_at: at, content: '🎉', tags: tagsFor() })
    relay.publish({ kind: 17, created_at: at, content: '🚀', tags: tagsFor(liveUrl.slice(0, -1)) })
    await expect(bubbles).toHaveText(['🎉', '🚀'])
    const rise = await bubbles.first().evaluate((element) => {
      const animation = element.getAnimations()[0] as Animation
      const effect = animation.effect as KeyframeEffect
      return {
        duration: effect.getTiming().duration,
        frames: effect.getKeyframes().map((frame) => frame.transform),
      }
    })
    expect(rise.duration).toBeGreaterThanOrEqual(3100)
    expect(rise.duration).toBeLessThanOrEqual(4600)
    expect(rise.frames[0]).toMatch(/translate\(0px, 0px\)/)
    expect(rise.frames.at(-1)).toMatch(/translate\([^,]+, -[\d.]+px\)/)
    await expect(bubbles).toHaveCount(0, { timeout: 6000 })
  } finally {
    await relay.close()
  }
})

test('Visuals preferences hide custom images and live reactions and persist across reloads', async ({
  page,
}) => {
  const relay = await startMockRelay()
  try {
    await openGuest(page, relay)
    const bubbles = page.locator('.live-reaction')
    let prefs = await visuals(page)
    await expect(prefs.show).toHaveAttribute('aria-pressed', 'true')
    await expect(prefs.custom).toHaveAttribute('aria-pressed', 'true')
    await prefs.done()
    relay.publish({
      kind: 17,
      created_at: now(),
      content: ':party:',
      tags: [...tagsFor(), ['emoji', 'party', image]],
    })
    await expect(bubbles.getByAltText(':party:')).toHaveAttribute('src', image)
    await expect
      .poll(() => bubbles.getByAltText(':party:').evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0)
    prefs = await visuals(page)
    await prefs.custom.click()
    await expect(prefs.custom).toHaveAttribute('aria-pressed', 'false')
    await prefs.done()
    relay.publish({
      kind: 17,
      created_at: now(),
      content: ':another:',
      tags: [...tagsFor(), ['emoji', 'another', image]],
    })
    await expect(bubbles.filter({ hasText: '❤️' })).not.toHaveCount(0)
    await expect(bubbles.locator('img')).toHaveCount(0)
    prefs = await visuals(page)
    await prefs.show.click()
    await expect(prefs.show).toHaveAttribute('aria-pressed', 'false')
    await prefs.done()
    await expect(bubbles).toHaveCount(0)
    relay.publish({ kind: 17, created_at: now(), content: '📈', tags: tagsFor() })
    // Give the loopback transport time to deliver any event from a leaked subscription.
    await page.waitForTimeout(250)
    await expect(bubbles).toHaveCount(0)
    await page.reload()
    prefs = await visuals(page)
    await expect(prefs.show).toHaveAttribute('aria-pressed', 'false')
    await expect(prefs.custom).toHaveAttribute('aria-pressed', 'false')
    await prefs.done()
    await expect(bubbles).toHaveCount(0)
    prefs = await visuals(page)
    await prefs.show.click()
    await prefs.done()
    await relay.subscribed(17)
    relay.publish({ kind: 17, created_at: now(), content: '👍', tags: tagsFor() })
    await expect(bubbles.filter({ hasText: '👍' })).toHaveCount(1)
  } finally {
    await relay.close()
  }
})

test('one click sends the last choice and opening or dismissing the picker never signs', async ({ page }) => {
  const account = await accountFixture(page)
  await page.goto('/live/')
  await signInFromLive(page)
  const quick = page.locator('#react')
  const toggle = page.getByRole('button', { name: 'Choose reaction' })
  const picker = page.locator('#reaction-picker')
  const sent = () => account.sent.filter((e) => e.kind === 17).map((e) => e.content)
  await expect(quick).toHaveAccessibleName('React with Heart')
  await quick.click()
  await expect(picker).toHaveCount(0)
  await expect.poll(sent).toEqual(['❤️'])

  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('Escape')
  await expect(toggle).toBeFocused()
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(sent()).toEqual(['❤️'])
  await toggle.press('Enter')
  await picker.getByRole('button', { name: 'Rocket' }).click()
  await expect(quick).toHaveText('🚀')
  await expect.poll(sent).toEqual(['❤️', '🚀'])

  await page.locator('#live-account').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click()
  await expect(quick).toBeDisabled()
  await page.reload()
  await signInFromLive(page)
  await expect(quick).toHaveAccessibleName('React with Rocket')
  await quick.click()
  await expect(picker).toHaveCount(0)
  await expect.poll(sent).toEqual(['❤️', '🚀', '🚀'])
})

test('a signed-in viewer can scroll their emoji pack and reuse the exact custom reaction', async ({
  page,
}) => {
  const account = await accountFixture(page)
  // The first and last images deliberately share a shortcode.
  const emojis = Array.from({ length: 96 }, (_, i) => [
    'emoji',
    `emoji_${i === 0 ? 95 : i}`,
    `https://emoji.example/${i}.png`,
  ])
  account.addAccountEvent(30030, [['d', 'my-emoji'], ...emojis])
  await page.goto('/live/')
  await signInFromLive(page)
  const react = page.locator('#react')
  const toggle = page.getByRole('button', { name: 'Choose reaction' })
  await toggle.click()
  await expectDefaults(page)
  const picker = page.locator('#reaction-picker')
  const pack = picker.locator('.packs')
  await expect(pack.getByRole('button')).toHaveCount(emojis.length)
  await expect(picker.getByText('Your emoji')).toBeVisible()
  const limits = await pack.evaluate((node) => ({
    displayed: node.clientHeight,
    total: node.scrollHeight,
    overflow: getComputedStyle(node).overflowY,
  }))
  expect(limits.total).toBeGreaterThan(limits.displayed)
  expect(limits.overflow).toBe('auto')
  const selected = picker.getByRole('button', { name: ':emoji_95:' }).last()
  await selected.scrollIntoViewIfNeeded()
  await selected.click()
  await expect(picker).toHaveCount(0)
  await expect.poll(() => account.publications.size).toBe(1)
  const [event] = account.publications.values()
  expect(event).toMatchObject({
    kind: 17,
    pubkey: account.pubkey,
    content: ':emoji_95:',
    tags: [...tagsFor(), [...emojis[95]!, `30030:${account.pubkey}:my-emoji`]],
  })
  expect(verifyEvent(event!)).toBe(true)
  expect(account.sent.filter((e) => e.kind === 17)).toHaveLength(1)
  await expect(page.locator('.live-reaction').getByAltText(':emoji_95:')).toBeVisible()
  await expect(react).toHaveAttribute('aria-busy', 'false')
  await page.reload()
  await expect(react.getByAltText(':emoji_95:')).toHaveAttribute('src', emojis[95]![2]!)
  await react.click()
  await expect(picker).toHaveCount(0)
  await expect.poll(() => account.sent.filter((e) => e.kind === 17)).toHaveLength(2)
  expect(account.sent.at(-1)).toMatchObject({ content: event!.content, tags: event!.tags })

  const prefs = await visuals(page)
  await prefs.custom.click()
  await prefs.done()
  await expect(react).toHaveText('❤️')
  await toggle.click()
  await expectDefaults(page)
  await expect(picker.getByRole('button')).toHaveCount(6)
  await page.keyboard.press('Escape')
  await expect(picker).toHaveCount(0)
  await expect(toggle).toBeFocused()
  await react.click()
  await expect.poll(() => account.sent.at(-1)?.content).toBe('❤️')
  const restore = await visuals(page)
  await restore.custom.click()
  await restore.done()
  await expect(react.getByAltText(':emoji_95:')).toHaveAttribute('src', emojis[95]![2]!)
})

test('an account without an emoji pack can send a default reaction with live visuals off and sign out', async ({
  page,
}) => {
  const account = await accountFixture(page)
  await page.goto('/live/')
  await signInFromLive(page)
  const react = page.locator('#react')
  const prefs = await visuals(page)
  await prefs.show.click()
  await prefs.done()
  await page.getByRole('button', { name: 'Choose reaction' }).click()
  await expectDefaults(page)
  const picker = page.locator('#reaction-picker')
  await expect(picker.getByRole('button')).toHaveCount(6)
  await picker.getByRole('button', { name: 'Heart' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Reaction sent' })).toBeVisible()
  await expect(page.locator('.live-reaction')).toHaveCount(0)
  await expect.poll(() => account.publications.size).toBe(1)
  const [event] = account.publications.values()
  expect(event).toMatchObject({ kind: 17, content: '❤️', pubkey: account.pubkey, tags: tagsFor() })
  expect(verifyEvent(event!)).toBe(true)
  await page.reload()
  await expect(react).toHaveAttribute('aria-disabled', 'false')
  await page.locator('#live-account').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click()
  await expect(react).toHaveAttribute('aria-disabled', 'true')
  await page.reload()
  await expect(react).toHaveAttribute('aria-disabled', 'true')
  await react.hover()
  await expect(page.getByRole('tooltip', { name: 'Sign in to react' })).toBeVisible()
  expect(account.sent.filter((e) => e.kind === 17)).toHaveLength(1)
})
