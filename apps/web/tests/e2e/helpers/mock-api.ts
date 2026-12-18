import type { Page } from '@playwright/test'

/** The public API as deployed: list pages of at most 200 rows (a larger `limit` is a 400), open CORS. */
export async function mockApi(page: Page, urls: string[]) {
  const calls: string[] = []
  await page.route('https://api.nostr.watch/**', (r) => {
    const u = new URL(r.request().url())
    const json = (status: number, body: unknown) =>
      r.fulfill({
        status,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type' },
        body: JSON.stringify(body),
      })
    if (r.request().method() !== 'OPTIONS') calls.push(`${r.request().method()} ${u.pathname}${u.search}`)
    if (u.pathname.endsWith('/relays/state')) {
      const relayUrl = u.searchParams.get('relayUrl')
      return relayUrl ? json(200, { relay: { relayUrl, state: 'online' } }) : json(400, {})
    }
    if (u.pathname.endsWith('/relays/online')) return json(200, { relays: urls })
    if (u.pathname.endsWith('/relays/offline')) return json(200, { relays: [] })
    const limit = Number(u.searchParams.get('limit'))
    const offset = Number(u.searchParams.get('offset'))
    if (limit > 200) return json(400, { error: { code: 'VALIDATION_ERROR' } })
    const rows = urls.slice(offset, offset + limit).map((relayUrl) => ({ relayUrl }))
    return json(200, { relays: rows, total: urls.length, limit, offset })
  })
  return calls
}
