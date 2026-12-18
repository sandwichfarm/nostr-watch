import { expect, test, type Page } from '@playwright/test'
import { accountFixture, probeFixture } from './helpers/account'
import { mockApi } from './helpers/mock-api'

const relay = '/relays/wss/2-25-5-92.sslip.io/'

async function allow(page: Page, workers: string[], reason: string, remember = false) {
  const prompt = page.getByRole('dialog', { name: 'Allow local probes?' })
  await expect(prompt).toContainText(reason, { timeout: 15000 })
  expect(workers).toEqual([])
  if (remember) await prompt.getByRole('checkbox', { name: "Don't ask me again" }).check()
  await prompt.getByRole('button', { name: 'allow local probes' }).click()
  await expect(prompt).toBeHidden()
}

test('sign in, discover the network, add a favorite and sign out across soft navigations', async ({
  page,
}) => {
  const { signIn, sent, publications } = await accountFixture(page)
  const { workers } = await probeFixture(page)
  await page.goto('/for-you/?motion=off')
  await signIn()
  const table = page.getByRole('table', { name: 'your relay network' })
  await expect(table.locator('tbody tr')).toHaveCount(10)
  await expect(page.getByText('6 of 12')).toBeVisible()
  await expect(page.locator('.identity img')).toHaveAttribute('referrerpolicy', 'no-referrer')
  await expect(page.locator('.twins')).toBeHidden()
  expect(workers).toEqual([])
  expect(sent).toEqual([])
  await table.locator('[data-add-relay="wss://atlas.example"]').click()
  const dialog = page.getByRole('dialog', { name: 'add to a list' })
  await expect(dialog.getByRole('button', { name: /favorites/ })).toHaveAttribute('aria-pressed', 'true')
  await dialog.getByRole('button', { name: 'add & publish' }).click()
  await expect(dialog.getByRole('status')).toContainText('added to favorites')
  expect(sent).toHaveLength(1)
  expect([...publications.values()]).toMatchObject([
    {
      kind: 30002,
      tags: [
        ['d', 'favorites'],
        ['relay', 'wss://river.example'],
        ['relay', 'wss://garden.example'],
        ['relay', 'wss://atlas.example'],
      ],
    },
  ])
  await dialog.getByRole('button', { name: 'done' }).click()
  await page.getByRole('button', { name: 'favorites', exact: true }).click()
  await expect(table.locator('tbody tr')).toHaveCount(3)
  await page.getByRole('button', { name: 'account, Rowan' }).click()
  await page
    .getByRole('navigation', { name: 'account' })
    .getByRole('link', { name: /relay lists/ })
    .click()
  await expect(page.getByRole('heading', { name: 'standard lists' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button', { name: 'account, Rowan' })).toBeVisible()
  await page.getByRole('button', { name: /favorites 3/ }).click()
  await expect(page.locator('.members')).toContainText('atlas.example')
  await page.getByRole('button', { name: 'account, Rowan' }).click()
  await page.getByRole('button', { name: 'sign out' }).click()
  await expect(page.locator('.shell-header').getByRole('button', { name: 'sign in' })).toBeVisible()
  await expect(page.locator('body')).not.toContainText('Rowan')
  await page.reload()
  await expect(page.getByRole('heading', { name: /manage your Nostr/ })).toBeVisible()
  await expect(page.locator('.members')).toHaveCount(0)
})

test('sign-in from a relay resumes the list action, with publishing disabled for read-only accounts', async ({
  page,
}) => {
  const { pubkey, sent } = await accountFixture(page)
  await probeFixture(page)
  // Hold back the account module to exercise a click on the server-rendered button.
  let release!: () => void
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/_astro/runtime-boot*.js', async (route) => {
    await held
    await route.continue()
  })
  await page.goto(relay + '?motion=off', { waitUntil: 'domcontentloaded' })
  await page.locator('[data-local-relay] [data-add-relay]').click()
  await expect(page.locator('#account-loading')).toBeVisible()
  release()
  const dialog = page.getByRole('dialog')
  await dialog.getByText('Read-only', { exact: true }).click()
  await dialog.getByRole('textbox', { name: 'Identity' }).fill(pubkey)
  await dialog.getByRole('button', { name: 'Continue' }).click()
  await expect(dialog).toHaveAccessibleName('add to a list')
  await expect(dialog).toContainText('wss://2-25-5-92.sslip.io')
  await expect(dialog).toContainText('sign in with a signer')
  await expect(dialog.getByRole('button', { name: 'add & publish' })).toBeDisabled()
  expect(sent).toEqual([])
})

test('remote sign-in keeps private relay URLs encrypted and clears the unlocked list on sign-out', async ({
  page,
}) => {
  const { remoteSigner, sent, publications } = await accountFixture(page)
  const { uri, methods } = await remoteSigner()
  const { workers } = await probeFixture(page)
  await page.goto('/lists/?motion=off')
  await page.locator('.shell-header').getByRole('button', { name: 'sign in' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByText('Remote signer', { exact: true }).click()
  const input = dialog.getByRole('textbox').first()
  await input.fill(uri)
  await input.press('Enter')
  const account = page.getByRole('button', { name: 'account, Rowan' })
  await expect(account).toBeVisible()
  await page.getByRole('button', { name: /private relays/ }).click()
  const unlock = page.getByRole('button', { name: 'unlock with NIP-44' })
  await unlock.click()
  await page.getByRole('textbox', { name: 'relay URL' }).fill('wss://private-relay.example')
  await page.getByRole('button', { name: 'add relay', exact: true }).click()
  await page.getByRole('button', { name: 'publish changes' }).click()
  await expect(page.locator('.editor')).toContainText('list accepted')
  expect([...publications.values()]).toMatchObject([{ kind: 10013, tags: [] }])
  expect(JSON.stringify([...publications.values()])).not.toContain('private-relay.example')
  await unlock.click()
  await expect(page.locator('.members')).toContainText('private-relay.example')
  expect(methods).toEqual(
    expect.arrayContaining(['connect', 'get_public_key', 'nip44_encrypt', 'sign_event', 'nip44_decrypt']),
  )
  expect(sent).toEqual([])
  expect(workers).toEqual([])
  await account.click()
  await page.getByRole('button', { name: 'sign out' }).click()
  await expect(page.locator('body')).not.toContainText('private-relay.example')
})

test('network-only checks and suggested write access work on a narrow phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 })
  const { signIn, sent } = await accountFixture(page)
  const { frames, workers } = await probeFixture(page)
  await page.goto('/for-you/?motion=off')
  await signIn()
  await page.getByRole('button', { name: 'probe my network' }).click()
  await allow(page, workers, '10 relays in your network')
  await expect.poll(() => frames.filter((op) => op === 'REQ').length).toBe(10)
  await expect(page.getByRole('table', { name: 'your relay network' }).locator('tbody .state')).toHaveCount(
    10,
  )
  await expect(page.locator('[data-personal-page] .table-wrap')).toBeVisible()
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(320)
  expect(
    await page.locator('.table-wrap').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1)
  await page.getByRole('button', { name: 'use for writing' }).click()
  const dialog = page.getByRole('dialog', { name: 'add to a list' })
  await expect(dialog.getByRole('button', { name: 'both' })).toHaveAttribute('aria-pressed', 'true')
  expect(sent).toEqual([])
  await dialog.getByRole('button', { name: 'update & publish' }).click()
  await expect(dialog.getByRole('status')).toContainText('updated read / write relays')
  expect(sent[0]?.tags).toContainEqual(['r', 'wss://atlas.example'])
})

test('NIP-65 access, inbox relays, and custom sets use explicit publication and keep favorites reserved', async ({
  page,
}) => {
  const { signIn, sent, publications } = await accountFixture(page)
  await page.goto('/lists/?motion=off')
  await signIn()
  const publish = async (kind: number) => {
    const count = sent.length
    await page.getByRole('button', { name: 'publish changes' }).click()
    await expect(page.locator('.editor [role=status]')).toContainText('accepted')
    expect(sent).toHaveLength(count + 1)
    expect(sent.at(-1)?.kind).toBe(kind)
    expect(publications.size).toBe(sent.length)
  }
  const add = async (url: string) => {
    await page.getByRole('textbox', { name: 'relay URL' }).fill(url)
    await page.getByRole('button', { name: 'add relay', exact: true }).click()
  }
  await page
    .getByRole('group', { name: 'access for wss://atlas.example' })
    .getByRole('button', { name: 'both' })
    .click()
  expect(sent).toEqual([])
  await publish(10002)
  expect(sent[0]!.tags).toContainEqual(['r', 'wss://atlas.example'])
  expect(sent[0]!.tags).toContainEqual(['r', 'wss://lighthouse.example', 'write'])
  await page.getByRole('button', { name: /inbox relays/ }).click()
  await add('wss://Inbox.example:443/')
  await publish(10050)
  expect(sent.at(-1)!.tags).toContainEqual(['relay', 'wss://inbox.example'])
  await page.getByRole('button', { name: 'new set' }).click()
  const name = page.getByRole('textbox', { name: 'set name' })
  await name.fill(' FavoritES ')
  await page.getByRole('button', { name: 'create draft' }).click()
  await expect(page.locator('.editor [role=alert]')).toContainText('built-in')
  await name.fill('Reading room')
  await page.getByRole('button', { name: 'create draft' }).click()
  await add('wss://reader.example')
  await publish(30002)
  expect(sent.at(-1)!.tags).toEqual([
    ['d', 'reading-room'],
    ['title', 'Reading room'],
    ['relay', 'wss://reader.example'],
  ])
  await page.getByRole('button', { name: 'rename' }).click()
  await page.getByRole('textbox', { name: 'name of relay set' }).fill('Library')
  await publish(30002)
  expect(sent.at(-1)!.tags).toContainEqual(['d', 'reading-room'])
  await page.getByRole('button', { name: 'delete', exact: true }).click()
  await page.getByRole('button', { name: 'publish deletion request' }).click()
  await expect(page.locator('.editor [role=status]')).toContainText('deletion request accepted')
  expect(sent.at(-1)!.kind).toBe(5)
  await expect(page.locator('.lists')).not.toContainText('Library')
  await expect(page.locator('.lists')).toContainText('favorites')
})

test('the pinned monitor checks on visits, shares results with checks and runs a bounded worker sweep', async ({
  page,
}) => {
  const { workers, frames } = await probeFixture(page)
  const { sent, publications } = await accountFixture(page)
  await page.goto('/monitors/?motion=off')
  const row = page.getByTestId('monitors-scroll').locator('tbody tr').first()
  await expect(row).toHaveAttribute('data-local-monitor', '')
  await expect(row.getByRole('checkbox')).toHaveCount(0)
  await row.getByText('local tests').click()
  await page.getByRole('button', { name: 'opportunistic' }).click()
  await allow(page, workers, 'Opportunistic mode', true)
  expect(workers).toEqual([])
  await page.goto(relay + '?motion=off')
  await expect(page.locator('[data-local-relay]')).toContainText('checked by local tests')
  await expect(page.locator('[data-local-breakdown]')).toBeVisible()
  expect(workers).toHaveLength(1)
  await page.goto(relay + 'checks/?motion=off')
  await expect(page.locator('[data-local-result]')).toContainText('local tests')
  await expect(page.locator('#check-open [data-local-breakdown]')).toContainText('local tests')
  await expect(page.locator('#check-read [data-local-breakdown]')).toContainText('first reply')
  expect(workers).toHaveLength(1)
  await page.locator('[data-local-result] a').click()
  await page.getByRole('button', { name: 'passive' }).click()
  await page.getByRole('button', { name: 'stop checks' }).click()
  await expect(page.getByRole('button', { name: 'resume automatic checks' })).toBeVisible()
  const before = workers.length
  await page.getByRole('button', { name: 'exhaustive' }).click()
  await expect(page.getByRole('button', { name: 'show more' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'check all', exact: true })).toBeVisible()
  expect(workers.length - before).toBe(2)
  expect(new Set(frames)).toEqual(new Set(['REQ', 'COUNT', 'CLOSE']))
  expect(sent).toEqual([])
  expect(publications.size).toBe(0)
  await page.getByRole('button', { name: 'clear results' }).click()
  await expect(page.getByText('no checks yet')).toBeVisible()
  await page.getByRole('textbox', { name: 'relay address' }).fill('wss://127.0.0.1')
  await page.getByRole('button', { name: 'probe locally' }).click()
  await expect(page.locator('main [role=alert]')).toContainText('public wss://')
})

test('directly opening a relay with no live sources tests just that address', async ({ page }) => {
  const { workers, frames } = await probeFixture(page)
  await page.addInitScript(() =>
    localStorage.setItem('nw.prefs.v1', JSON.stringify({ 'sources.enabled': [] })),
  )
  await page.goto(relay + '?motion=off')
  await allow(page, workers, 'wss://2-25-5-92.sslip.io')
  await expect(page.locator('[data-local-relay]')).toContainText('checked by local tests')
  expect(workers).toHaveLength(1)
  expect(frames.filter((type) => type === 'REQ')).toHaveLength(1)
})

test('a direct relay visit asks for that address only and needs no fallback when the API answers', async ({
  page,
}) => {
  const { workers } = await probeFixture(page)
  const calls = await mockApi(page, [])
  const cvm: string[] = []
  page.on('websocket', (ws) => {
    if (new URL(ws.url()).hostname.endsWith('.contextvm.org')) cvm.push(ws.url())
  })
  await page.goto(relay + '?motion=off')
  await expect
    .poll(() =>
      page.evaluate(() =>
        (JSON.parse(sessionStorage.getItem('nw.health.v1') ?? '{}').log ?? []).some(
          (e: { src: string; kind: string }) => e.src === 'rest' && e.kind === 'ok',
        ),
      ),
    )
    .toBe(true)
  expect(calls).toEqual(['GET /v2/relays/state?relayUrl=wss%3A%2F%2F2-25-5-92.sslip.io'])
  await expect(page.getByRole('dialog', { name: 'Allow local probes?' })).toBeHidden()
  expect(workers).toEqual([])
  expect(cvm).toEqual([])
})

test('switching off automatic failover leaves manual local checks available', async ({ page }) => {
  const { workers } = await probeFixture(page)
  await page.addInitScript(() =>
    localStorage.setItem('nw.prefs.v1', JSON.stringify({ 'sources.enabled': [], 'sources.failover': false })),
  )
  await page.goto(relay + '?motion=off')
  await page.locator('[data-account-slot][data-hydrated]').waitFor()
  await expect(page.locator('[data-local-relay]')).not.toContainText('checked by local tests')
  expect(workers).toEqual([])
  await page.locator('[data-local-relay]').getByRole('button', { name: 'probe locally' }).click()
  await allow(page, workers, 'this relay once')
  await expect(page.locator('[data-local-relay]')).toContainText('checked by local tests')
  expect(workers).toHaveLength(1)
})

test('with all live providers unavailable, local tests supply the fourth source by default', async ({
  page,
}) => {
  const { workers } = await probeFixture(page)
  await page.route('https://api.nostr.watch/**', (route) =>
    route.fulfill({ status: 402, headers: { 'access-control-allow-origin': '*' } }),
  )
  await page.routeWebSocket(/^wss:\/\/(?![^/]*\.contextvm\.org)/, (ws) =>
    ws.onMessage((frame) => {
      const [op, id] = JSON.parse(String(frame))
      if (op === 'REQ') ws.send(JSON.stringify(['CLOSED', id, 'restricted: offline']))
    }),
  )
  await page.goto('/relays/?motion=off')
  await allow(page, workers, 'Live sources are unavailable')
  await expect(page.locator('[data-state-source]')).toHaveText(/api: payment required · cvm: .+ · nip-66: /)
  await expect(page.locator('[data-state-source]')).toHaveAttribute('data-state-source', 'local', {
    timeout: 15000,
  })
  await expect(page.locator('.src-seg .src-name')).toHaveText('via local tests')
  await expect.poll(() => workers.length).toBe(2)
  await page.getByRole('link', { name: 'view local tests' }).click()
  await expect(page.getByRole('button', { name: 'off', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(
    page.getByRole('table', { name: 'local checks' }).locator('tbody .state').first(),
  ).toBeVisible()
})
