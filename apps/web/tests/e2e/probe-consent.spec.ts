import { expect, test, type Page } from '@playwright/test'
import { probeFixture } from './helpers/account'
import { useRelaySnapshot } from './helpers/snapshot'

const prompt = (page: Page) => page.getByRole('dialog', { name: 'Allow local probes?' })

async function openLocalTests(page: Page) {
  const fixture = await probeFixture(page)
  await useRelaySnapshot({ page })
  await page.goto('/monitors/local/?motion=off')
  await expect(page.getByRole('textbox', { name: 'relay address' })).toBeVisible()
  return fixture
}

test('manual probes ask each time until allowed permanently, and the choice can be reset', async ({
  page,
}) => {
  const { workers, frames } = await openLocalTests(page)
  const dialog = prompt(page)
  const remember = dialog.getByRole('checkbox', { name: "Don't ask me again", exact: true })
  const allow = dialog.getByRole('button', { name: 'allow local probes' })
  const results = page.getByRole('table', { name: 'local checks' })
  const probe = async (host: string) => {
    await page.getByRole('textbox', { name: 'relay address' }).fill('wss://' + host)
    await page.getByRole('button', { name: 'probe locally' }).click()
  }

  await probe('first.example')
  await expect(dialog).toContainText('wss://first.example')
  await expect(dialog).toContainText('IP address')
  await expect(dialog.getByRole('button', { name: 'cancel' })).toBeFocused()
  await expect(remember).not.toBeChecked()
  await remember.check()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(results).toContainText('no checks yet')
  expect(workers).toEqual([])
  expect(frames).toEqual([])

  await probe('first.example')
  await expect(remember).not.toBeChecked()
  await allow.click()
  await expect(results).toContainText('first.example')

  await probe('second.example')
  await expect(dialog).toContainText('wss://second.example')
  await remember.check()
  await allow.click()
  await expect(results).toContainText('second.example')

  await page.reload()
  await probe('third.example')
  await expect(results).toContainText('third.example')
  await expect(dialog).toBeHidden()

  await page.getByRole('button', { name: 'ask before probing again' }).click()
  await probe('fourth.example')
  await expect(dialog).toContainText('wss://fourth.example')
  await expect(remember).not.toBeChecked()
  await dialog.getByRole('button', { name: 'cancel' }).click()
  await expect(results).not.toContainText('fourth.example')
})

test('declining exhaustive checks leaves supplemental probes off and preferences open', async ({ page }) => {
  const { workers } = await openLocalTests(page)
  const drawer = page.getByRole('dialog', { name: 'preferences' })
  // The shell registers shortcuts at idle.
  await expect(async () => {
    await page.locator('body').press(',')
    await expect(drawer).toBeVisible({ timeout: 500 })
  }).toPass({ timeout: 10_000 })
  const modes = drawer.getByRole('group', { name: 'supplemental local probes' })
  const exhaustive = modes.getByRole('button', { name: 'exhaustive' })
  await exhaustive.click()
  await expect(prompt(page)).toContainText('Exhaustive')
  expect(workers).toEqual([])
  await page.keyboard.press('Escape')
  await expect(prompt(page)).toBeHidden()
  await expect(drawer).toBeVisible()
  await expect(modes.getByRole('button', { name: 'off', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(exhaustive).toHaveAttribute('aria-pressed', 'false')
  expect(workers).toEqual([])
})

test('declining automatic fallback keeps the relay snapshot without starting local probes', async ({
  page,
}) => {
  const { workers, frames } = await probeFixture(page)
  await page.addInitScript(() =>
    localStorage.setItem('nw.prefs.v1', JSON.stringify({ 'sources.enabled': [] })),
  )
  await page.goto('/relays/?motion=off')
  const dialog = prompt(page)
  await expect(dialog).toContainText('Live sources are unavailable')
  expect(workers).toEqual([])
  await dialog.getByRole('button', { name: 'cancel' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.locator('[data-relays-island] tbody tr[data-key]').first()).toBeVisible()
  await expect(page.locator('.src-seg .src-name')).not.toHaveText('via local tests')
  await expect(page.locator('[data-state-source]')).toHaveAttribute('data-state-source', 'snapshot')
  expect(workers).toEqual([])
  expect(frames).toEqual([])

  await page.getByRole('link', { name: 'view local tests' }).click()
  await page.getByRole('button', { name: 'retry local fallback' }).click()
  await expect(dialog).toContainText('Live sources are unavailable')
  expect(workers).toEqual([])
  await dialog.getByRole('button', { name: 'allow local probes' }).click()
  await expect(page.getByText('fallback active', { exact: true })).toBeVisible()
  await expect.poll(() => workers.length).toBe(2)
  const menu = page.locator('[data-probe-menu]')
  await expect(menu.locator('.probe-switch')).toContainText('fallback')
  await menu.locator('.probe-switch').click()
  await expect(menu.getByRole('button', { name: 'off default' })).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
})

test('a failed permission dialog download cannot start a worker', async ({ page }) => {
  await page.route('**/_astro/ProbeConsent*.js', (route) => route.abort())
  const { workers, frames } = await openLocalTests(page)
  await page.getByRole('button', { name: 'exhaustive' }).click()
  await expect(page.locator('main [role=alert]')).toContainText('could not load the permission prompt')
  await expect(page.getByRole('button', { name: 'off', exact: true })).toHaveAttribute('aria-pressed', 'true')
  expect(workers).toEqual([])
  expect(frames).toEqual([])
})

test('a one-time sweep does not grant permission to a persistent mode', async ({ page }) => {
  const { workers } = await openLocalTests(page)
  const dialog = prompt(page)
  const allow = dialog.getByRole('button', { name: 'allow local probes' })
  const passive = page.getByRole('button', { name: 'passive', exact: true })
  await page.getByRole('button', { name: 'check all', exact: true }).click()
  await expect(dialog).toContainText('one-time check')
  expect(workers).toEqual([])
  await allow.click()
  const trigger = page.locator('[data-probe-menu] .probe-switch')
  await expect(trigger).toContainText('running')
  await page.getByRole('button', { name: 'stop checks' }).click()
  await expect(trigger).toContainText('off')
  const before = workers.length
  await passive.click()
  await expect(dialog).toContainText('Passive mode')
  expect(workers.length).toBe(before)
  await allow.click()
  await expect(passive).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'stop checks' }).click()
  const stopped = workers.length
  await page.reload()
  await expect(dialog).toContainText('Passive mode')
  expect(workers.length).toBe(stopped)
  await dialog.getByRole('button', { name: 'cancel' }).click()
  await expect(page.getByRole('button', { name: 'off', exact: true })).toHaveAttribute('aria-pressed', 'true')
  expect(workers.length).toBe(stopped)
})

test('a press before hydration waits for permission and can be cancelled', async ({ page }) => {
  const { workers, frames } = await probeFixture(page)
  await useRelaySnapshot({ page })
  let release!: () => void
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/_astro/runtime-boot*.js', async (route) => {
    await held
    await route.continue()
  })
  await page.goto('/relays/wss/2-25-5-92.sslip.io/?motion=off', { waitUntil: 'domcontentloaded' })
  await page.locator('[data-probe-now]').click()
  await expect(page.locator('[data-probe-now]')).toHaveText('loading…')
  release()
  const dialog = prompt(page)
  await expect(dialog).toContainText('wss://2-25-5-92.sslip.io')
  await dialog.getByRole('button', { name: 'cancel' }).click()
  await expect(page.getByRole('button', { name: 'probe locally' })).toBeVisible()
  expect(workers).toEqual([])
  expect(frames).toEqual([])
})

test('declining a scoped fallback keeps the manual probe available on the no-signal page', async ({
  page,
}) => {
  const { workers, frames } = await probeFixture(page)
  await page.addInitScript(() =>
    localStorage.setItem('nw.prefs.v1', JSON.stringify({ 'sources.enabled': [] })),
  )
  await page.goto('/relays/wss/unknown.example/')
  const dialog = prompt(page)
  await expect(dialog.locator('code')).toHaveText('wss://unknown.example')
  await dialog.getByRole('button', { name: 'cancel' }).click()
  await expect(page.locator('[data-fallback="ok"][data-phase="none"]')).toBeVisible()
  expect(workers).toEqual([])
  expect(frames).toEqual([])
  await page.getByRole('button', { name: 'probe locally' }).click()
  await expect(dialog).toContainText('this relay once')
  await dialog.getByRole('button', { name: 'allow local probes' }).click()
  await expect(page.locator('[data-phase="complete"] .local-action')).toContainText('checked by local tests')
  expect(workers).toHaveLength(1)
  expect(frames.filter((f) => f === 'REQ')).toHaveLength(1)
})

test('fallback for an address outside the snapshot asks about that relay only', async ({ page }) => {
  const { workers, frames } = await probeFixture(page)
  await page.addInitScript(() =>
    localStorage.setItem('nw.prefs.v1', JSON.stringify({ 'sources.enabled': [] })),
  )
  await page.goto('/relays/_/?url=wss%3A%2F%2Funknown.example%2F&motion=off')
  const dialog = prompt(page)
  await expect(dialog).toContainText('this relay')
  await expect(dialog.locator('code')).toHaveText('wss://unknown.example')
  expect(workers).toEqual([])
  expect(frames).toEqual([])
  await dialog.getByRole('button', { name: 'allow local probes' }).click()
  await expect(page.locator('[data-fallback]')).toContainText('checked by local tests')
  expect(workers).toHaveLength(1)
  expect(frames.filter((f) => f === 'REQ')).toHaveLength(1)
})
