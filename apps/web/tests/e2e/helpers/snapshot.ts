import type { Page } from '@playwright/test'

// Keep the build's rows stable for UI tests. A real provider can change the rows or
// fail mid-interaction and correctly trigger a local-probe permission dialog.
export async function useRelaySnapshot({ page }: { page: Page }) {
  await page.addInitScript(() => {
    if (window === window.top && !localStorage.getItem('nw.prefs.v1'))
      localStorage.setItem('nw.prefs.v1', JSON.stringify({ 'table.live': false }))
  })
}
