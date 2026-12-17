import { expect, test } from '@playwright/test'

// Exercises src/runtime/browser-env.ts and src/workers/opfs-sqlite.worker.ts in a real browser:
// the persistent shell boots the runtime and records which local store was chosen.
test('the runtime picks a local store (OPFS worker, else IndexedDB, else memory)', async ({
  page,
  browserName,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/relays/')
  const kind = await page.waitForFunction(() => document.documentElement.dataset.storage, null, {
    timeout: 15_000,
  })
  const value = await kind.jsonValue()
  expect(['opfs', 'idb', 'memory']).toContain(value)
  if (browserName === 'chromium') expect(value).toBe('opfs')
  expect(errors).toEqual([])
})

test('the storage.backend pref forces the memory fallback', async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem('nw.prefs.v1', JSON.stringify({ 'storage.backend': 'memory' })),
  )
  await page.goto('/relays/')
  await expect(page.locator('html')).toHaveAttribute('data-storage', 'memory', { timeout: 15_000 })
})
