import { describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/svelte'
import { tick } from 'svelte'
import type { RelayPatch } from '../../sources/contract.ts'

// The relays page's map rings a relay once a live NIP-66 report for it arrives (RelaysView's live keys feed
// islands/map). The live layer is replaced by a hand that delivers patches; the merge itself is the real one.
let deliver: (p: RelayPatch[]) => void = () => {}
vi.mock('../relays/live.ts', async (orig) => ({
  ...(await orig<typeof import('../relays/live.ts')>()),
  startLive: (_rt: unknown, _relays: string[], onPatches: (p: RelayPatch[]) => void) => {
    deliver = onPatches
    return () => {}
  },
}))
vi.mock('../../runtime/store.ts', () => ({ getRuntime: () => ({ pool: {}, eventStore: {} }) }))
vi.mock('../../sources/state-chain.ts', () => ({
  nip66Since: () => async () => [],
  runStateChain: async () => ({ source: 'nip66', skipped: [], note: '', patches: [] }),
}))

const { default: RelaysView } = await import('../relays/RelaysView.svelte')
const { toRows } = await import('../../table/row.ts')

describe('relays map › seen live', () => {
  it('rings the relay a live report arrived for', async () => {
    const now = Math.floor(Date.now() / 1000)
    const relays = toRows(
      [
        { url: 'wss://a.example/', state: 'online', geo: [52.5, 13.4], seenBy: 1, lastSeen: now },
        { url: 'wss://b.example/', state: 'online', geo: [-33.9, 151.2], seenBy: 1, lastSeen: now },
      ].map((r) => ({
        ...r,
        rtt: { open: 10, read: null, write: null },
        nips: [1],
        software: {},
        requirements: {},
      })),
    )
    history.replaceState(null, '', '/relays/?view=map')
    const ui = render(RelaysView, { relays, liveRelays: ['wss://monitor-relay.example/'] })
    await vi.waitFor(() => expect(ui.container.querySelectorAll('[data-cells] [data-mark]')).toHaveLength(2))
    expect(ui.container.querySelectorAll('.mk.seen')).toHaveLength(0)
    deliver([{ url: 'wss://b.example/', state: 'online', reports: [[3600, now, 'abcdef01']] }])
    await tick()
    await vi.waitFor(() => expect(ui.container.querySelectorAll('.mk.seen')).toHaveLength(1))
    const seen = ui.container.querySelector('.mk.seen')!
    expect(seen.getAttribute('aria-label')).toMatch(/^b\.example, .*seen live$/)
    expect(seen.querySelector('.ring')).not.toBeNull()
    expect(seen.classList.contains('fresh')).toBe(true)
    ui.unmount()
    history.replaceState(null, '', '/')
  })
})
