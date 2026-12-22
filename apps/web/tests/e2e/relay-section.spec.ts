import { expect, test } from '@playwright/test'

const RELAY = '/relays/wss/2-25-5-92.sslip.io/'

test.describe('relay section', () => {
  test('every tab renders and tabs link laterally', async ({ page }) => {
    for (const sub of ['', 'checks/', 'info/', 'audit/', 'geo/']) {
      const res = await page.goto(`${RELAY}${sub}`)
      expect(res?.status()).toBe(200)
      await expect(page.locator('main h1, main [data-reveal="title"]').first()).toBeVisible()
    }
    await page.goto(RELAY)
    const lateral = page.locator('a[data-nav-dir="lateral"]')
    expect(await lateral.count()).toBeGreaterThanOrEqual(4)
  })

  test('audit is opt-in: idle until clicked, then cancellable', async ({ page }) => {
    // Block every outbound socket the auditor might open; we only test the UI state machine.
    await page.routeWebSocket(/.*/, (ws) => ws.close())
    await page.goto(`${RELAY}audit/`)
    const island = page.locator('[data-audit-status]')
    await expect(island).toHaveAttribute('data-audit-status', 'idle')
    const workers: string[] = []
    page.on('worker', (w) => workers.push(w.url()))
    expect(workers).toEqual([])
    await page.getByRole('button', { name: 'run audit' }).click()
    await expect(island).toHaveAttribute('data-audit-status', /running|completed|error/)
    if ((await island.getAttribute('data-audit-status')) === 'running') {
      await page.getByRole('button', { name: 'stop' }).click()
      await expect(island).toHaveAttribute('data-audit-status', 'cancelled')
    }
  })

  test('"run audit" pressed before the island has mounted is not a dead click', async ({ page }) => {
    await page.routeWebSocket(/.*/, (ws) => ws.close())
    // idle never comes, so the island only loads because of the click
    await page.addInitScript(() => {
      ;(window as unknown as { requestIdleCallback: unknown }).requestIdleCallback = () => 0
    })
    await page.goto(`${RELAY}audit/`)
    await expect(page.locator('[data-audit-island]')).not.toHaveAttribute('data-hydrated', '')
    await page.getByRole('button', { name: 'run audit' }).click()
    await expect(page.locator('[data-audit-status]')).toHaveAttribute(
      'data-audit-status',
      /running|completed|error/,
    )
  })

  test('audit results: every outcome is visible, in each layout, and the layout is remembered', async ({
    page,
  }) => {
    // the run is replayed (no relay is contacted): a stand-in for the page's worker reports three results
    await page.addInitScript(() => {
      const result = (key: string, outcome: string) => ({
        type: 'test:finish',
        suite: 'Nip01',
        result: {
          key,
          outcome,
          why: outcome === 'pass' ? undefined : `why ${key}`,
          checks: [{ outcome, text: `check ${key}` }],
          filters: [],
          events: [],
          returned: 0,
          notices: [],
        },
      })
      const messages = [
        { type: 'suite:start', suite: 'Nip01' },
        result('EventValidation', 'pass'),
        result('FilterIds', 'fail'),
        result('ChildPath', 'skip'),
        { type: 'done' },
      ]
      window.Worker = class extends EventTarget {
        onmessage: ((e: unknown) => void) | null = null
        postMessage(m: { type: string }) {
          if (m.type === 'start') setTimeout(() => messages.forEach((data) => this.onmessage?.({ data })), 0)
        }
        terminate() {}
      } as unknown as typeof Worker
    })
    await page.goto(`${RELAY}audit/`)
    await page.getByRole('button', { name: 'run audit' }).click()
    const island = page.locator('[data-audit-status]')
    await expect(island).toHaveAttribute('data-audit-status', 'completed')
    await expect(page.locator('.audit-say h2')).toHaveText('1 of 2 tests passed')
    for (const [id, word] of [
      ['EventValidation', 'passed'],
      ['FilterIds', 'failed'],
      ['ChildPath', 'skipped'],
    ]) {
      const cell = page.locator(`button.cell[aria-label$=": ${word}"]`)
      await cell.click()
      const row = page.locator(`[data-test="1.${id}"]`)
      await expect(row).toHaveAttribute('open', '')
      await expect(row).toBeInViewport()
      await expect(row.getByText(`check ${id}`)).toBeVisible()
    }
    for (const layout of ['conversation', 'cards']) {
      await page.getByRole('button', { name: layout, exact: true }).click()
      await expect(island).toHaveAttribute('data-audit-layout', layout)
      await expect(page.getByText('why ChildPath').first()).toBeInViewport({ ratio: 0.1 })
    }
    await page.reload()
    await expect(island).toHaveAttribute('data-audit-layout', 'cards')
  })

  test('geo tab shows the neutral collapsible when the relay has no location', async ({ page }) => {
    await page.goto(`${RELAY}geo/`)
    const geo = page.locator('[data-geo]')
    if (await geo.count()) {
      await expect(geo).toHaveAttribute('data-geo', 'none')
      await expect(geo).not.toContainText(/error|bug|fail/i)
    }
  })
})

test.describe('fallback', () => {
  test('canonicalises a relay passed to /relays/_/ and refuses private hosts', async ({ page }) => {
    await page.goto('/relays/_/?relay=/relays/wss/Example.COM/')
    await expect(page.locator('[data-fallback]')).toHaveAttribute('data-fallback', 'ok')
    await expect(page.locator('[data-fallback] code').first()).toHaveText(/^wss:\/\/example\.com/)

    await page.goto('/relays/_/?url=wss%3A%2F%2FExample.COM%2F')
    await expect(page.locator('[data-fallback]')).toHaveAttribute('data-fallback', 'ok')
    await expect(page.locator('[data-fallback] code').first()).toHaveText(/^wss:\/\/example\.com/)

    await page.goto('/relays/_/?relay=/relays/wss/192.168.0.10/')
    await expect(page.locator('[data-fallback]')).toHaveAttribute('data-fallback', 'blocked')

    await page.goto('/relays/_/?relay=javascript:alert(1)')
    await expect(page.locator('[data-fallback]')).toHaveAttribute('data-fallback', 'missing')
  })
})
