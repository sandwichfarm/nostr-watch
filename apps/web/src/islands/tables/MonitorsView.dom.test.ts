import { describe, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import type { MonitorRow } from '../../table/others'

// the live module is mocked: what the relays answer is the test's choice
const live = vi.hoisted(() => ({
  newest: new Map<string, number>(),
  countRelays: vi.fn(async (..._a: unknown[]): Promise<{ n: number; complete: boolean } | null> => null),
  countLatest: vi.fn(
    async (..._a: unknown[]): Promise<{ n: number; complete: boolean; newest: number | null } | null> => null,
  ),
}))
vi.mock('./monitors-live.ts', () => ({
  newestReports: async () => live.newest,
  watchAnnouncements: () => () => {},
  countRelays: (...a: unknown[]) => live.countRelays(...a),
  countLatest: (...a: unknown[]) => live.countLatest(...a),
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
  // owner bug: a multi-network daily monitor (Fisherman) showed inactive when the relays answered for the other
  // monitors but not for it: its snapshot report was judged at now, so a build older than its window read overdue
  it('keeps the snapshot judgement of a monitor the relays said nothing about, while others answered', async () => {
    live.newest = new Map([[pk('b'), Math.floor(Date.now() / 1000) - 60]])
    localStorage.clear()
    history.replaceState(null, '', '/monitors/')
    document.body.innerHTML = `<div data-table-island-host="monitors" data-monitors="${pk('a')},${pk('b')}" data-live="wss://relay.example"></div>`
    const host = document.querySelector<HTMLElement>('[data-table-island-host]')!
    const daily = { ...row('a', AT - 600), frequency: 86400, networks: ['clearnet', 'fips', 'i2p', 'tor'] }
    const app = mount(MonitorsView, { target: host, props: { rows: [daily, row('b', AT - 60)], at: AT } })
    flushSync()
    await vi.waitFor(() => expect(host.dataset.monitorsLive).toBe('on'))
    await tick()
    const state = (c: string) =>
      document.querySelector(`tbody tr[data-pubkey="${pk(c)}"] .state`)!.textContent
    expect(state('b')).toBe('on schedule')
    expect(state('a')).toBe('on schedule')
    unmount(app)
  })
})

describe('monitors view: the `?` count', () => {
  // `a` is a default (counted at build); `b` (overdue) and `c` (on schedule) are not, so they show `?`
  async function click(which: 'b' | 'c') {
    live.newest = new Map()
    live.countRelays.mockClear().mockResolvedValue({ n: 7, complete: true })
    live.countLatest
      .mockClear()
      .mockResolvedValue({ n: 1234, complete: true, newest: Math.floor(Date.now() / 1000) - 3 * 86400 - 60 })
    localStorage.clear()
    history.replaceState(null, '', '/monitors/')
    document.body.innerHTML = `<div data-table-island-host="monitors" data-monitors="${pk('a')}" data-live="wss://relay.example"></div>`
    const host = document.querySelector<HTMLElement>('[data-table-island-host]')!
    const rows = [row('a', AT - 60), row('b', AT - 10 * 86400), row('c', AT - 60)]
    const app = mount(MonitorsView, { target: host, props: { rows, at: AT } })
    flushSync()
    await vi.waitFor(() => expect(host.dataset.monitorsLive).toBe('on'))
    const hide = host.querySelector<HTMLInputElement>('.mon-hide input[type="checkbox"]')!
    if (hide.checked) hide.click()
    flushSync()
    const tr = host.querySelector<HTMLElement>(`tr[data-pubkey="${pk(which)}"]`)!
    const q = tr.querySelector<HTMLButtonElement>('button.mon-q')!
    const qTitle = q.title
    q.click()
    await vi.waitFor(() => expect(tr.querySelector('.mon-count button')).toBeNull())
    await vi.waitFor(() => expect(tr.querySelector('.mon-count [aria-label="counting"]')).toBeNull())
    const span = tr.querySelector<HTMLElement>('.mon-count span')!
    const out = { qTitle, text: span.textContent, cls: span.className, title: span.title }
    unmount(app)
    return out
  }

  it("counts an inactive monitor's last reports, whatever their age, and marks the count not current", async () => {
    const r = await click('b')
    expect(r.qTitle).toMatch(/last reports \(not current\)/)
    expect(live.countLatest).toHaveBeenCalledTimes(1)
    expect(live.countRelays).not.toHaveBeenCalled()
    expect(r.text).toBe('1,234')
    expect(r.cls).toContain('muted')
    expect(r.cls).toContain('mon-stale')
    expect(r.title).toBe('relays in its last reports (3 days old, not current)')
  })

  it('counts an active monitor within its window, shown as current', async () => {
    const r = await click('c')
    expect(r.qTitle).toMatch(/reports now/)
    expect(live.countRelays).toHaveBeenCalledTimes(1)
    expect(live.countLatest).not.toHaveBeenCalled()
    expect(r.text).toBe('7')
    expect(r.cls).not.toContain('mon-stale')
    expect(r.title).toBe('')
  })
})
