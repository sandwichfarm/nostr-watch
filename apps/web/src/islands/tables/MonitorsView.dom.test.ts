import { describe, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import type { MonitorRow } from '../../table/others'

// the live module is mocked: what the relays answer is the test's choice
const live = vi.hoisted(() => ({ newest: new Map<string, number>() }))
vi.mock('./monitors-live.ts', () => ({
  newestReports: async () => live.newest,
  watchAnnouncements: () => () => {},
  countRelays: async () => null,
}))
import MonitorsView from './MonitorsView.svelte'

const AT = Math.floor(Date.now() / 1000) - 2 * 86400 // a two-day-old snapshot
const pk = (c: string) => c.repeat(64)
const row = (c: string, lastReport: number | null): MonitorRow => ({
  pubkey: pk(c),
  name: c,
  path: `/monitors/npub1${c}/`,
  nostrwatch: false,
  frequency: 3600,
  checks: [],
  networks: ['clearnet'],
  relaysSeen: 5,
  relaysReported: null,
  lastReport,
  located: false,
})

async function render(newest: Map<string, number>) {
  live.newest = newest
  localStorage.clear()
  history.replaceState(null, '', '/monitors/')
  document.body.innerHTML = `<div data-table-island-host="monitors" data-monitors="${pk('a')}" data-live="wss://relay.example"></div>`
  const host = document.querySelector<HTMLElement>('[data-table-island-host]')!
  const app = mount(MonitorsView, { target: host, props: { rows: [row('a', AT - 60)], at: AT } })
  flushSync()
  await vi.waitFor(() => expect(host.dataset.monitorsLive).toBe('on'))
  await tick()
  const state = document.querySelector('tbody tr .state')!.textContent
  unmount(app)
  return state
}

describe('monitors view: live activity', () => {
  it('keeps judging as of the snapshot when no relay answered', async () => {
    expect(await render(new Map())).toBe('on schedule')
  })
  it('judges again, now, when the relays answered (an old report is overdue now)', async () => {
    expect(await render(new Map([[pk('a'), AT - 60]]))).toBe('overdue')
  })
})
