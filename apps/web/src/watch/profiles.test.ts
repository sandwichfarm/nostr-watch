import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'applesauce-core/helpers'
import { requestOnce } from '../napplets/relay-req.ts'
import { prefs } from '../prefs/index.ts'
import { watchProfiles } from './profiles.ts'
import type { WatchSeed } from './model.ts'

vi.mock('../napplets/relay-req.ts', () => ({ requestOnce: vi.fn() }))
const req = vi.mocked(requestOnce)
const active = generateSecretKey()
const inactive = generateSecretKey()
const operator = generateSecretKey()
const a = getPublicKey(active)
const b = getPublicKey(inactive)
const c = getPublicKey(operator)
const host = {
  dataset: { profileRelays: 'wss://a.example,wss://b.example,wss://a.example', monitors: a },
} as unknown as HTMLElement
const seed: WatchSeed = {
  at: 100,
  network: {
    relays: 0,
    online: 0,
    stale: 0,
    offline: 0,
    monitors: 2,
    operators: 1,
    software: 0,
    medianOpen: null,
  },
  monitors: [
    { key: a, name: 'Active', geo: null },
    { key: b, name: 'Inactive', geo: null },
  ],
  operators: { [c]: 'Operator' },
  relays: [],
  software: [],
  changes: [],
  observations: [],
  lud16: { [a]: 'old@example.com', [b]: 'inactive@example.com' },
}
const profile = (lud16: unknown, created_at = 100, sk = active) =>
  finalizeEvent({ kind: 0, created_at, content: JSON.stringify({ lud16 }), tags: [] }, sk)
const p = prefs()
const previous = {
  live: p.get('table.live'),
  enabled: p.get('sources.enabled'),
  selected: p.get('monitors.selected'),
}

beforeEach(() => {
  vi.useFakeTimers()
  p.set('table.live', true)
  p.set('sources.enabled', ['nip66'])
  p.set('monitors.selected', [a])
  req.mockReset()
})
afterEach(() => {
  p.set('table.live', previous.live)
  p.set('sources.enabled', previous.enabled)
  p.set('monitors.selected', previous.selected)
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('Watch Lightning profile lookup', () => {
  it('prefers the newest signed profile and ignores forged and unrelated answers', async () => {
    const good = profile('New@Example.org', 200)
    const forged = {
      ...JSON.parse(JSON.stringify(good)),
      created_at: 300,
      content: '{"lud16":"forged@example.org"}',
    }
    req.mockImplementation(async (relay) => ({
      events:
        relay === 'wss://a.example'
          ? [profile('older@example.org'), forged, profile('unrelated@example.org', 300, inactive)]
          : [good],
      eose: true,
    }))
    const get = watchProfiles(host, seed)
    expect(await Promise.all([get(a), get(a)])).toEqual(['New@example.org', 'New@example.org'])
    expect(req.mock.calls.map(([url, filter]) => [url, filter])).toEqual([
      ['wss://a.example', { kinds: [0], authors: [a] }],
      ['wss://b.example', { kinds: [0], authors: [a] }],
    ])
    expect(await get(a)).toBe('New@example.org')
    expect(req).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(5 * 60_000)
    req.mockResolvedValue({ events: [profile('fresh@example.org', 400)], eose: true })
    expect(await get(a)).toBe('fresh@example.org')
    expect(req).toHaveBeenCalledTimes(4)
  })

  it('honors disabled live data and sources, and does not request unselected monitors', async () => {
    const get = watchProfiles(host, seed)
    p.set('table.live', false)
    expect(await get(a)).toBe('old@example.com')
    p.set('table.live', true)
    p.set('sources.enabled', ['rest'])
    expect(await get(a)).toBe('old@example.com')
    p.set('sources.enabled', ['nip66'])
    expect(await get(b)).toBe('inactive@example.com')
    expect(await get('invalid')).toBeNull()
    expect(req).not.toHaveBeenCalled()
    req.mockResolvedValue({ events: [profile('operator@example.org', 200, operator)], eose: true })
    expect(await get(c)).toBe('operator@example.org')
    expect(req.mock.calls.every(([, f]) => f.authors.length === 1 && f.authors[0] === c)).toBe(true)
  })

  it('uses the seed on unavailable profiles but respects a signed removal or invalid address', async () => {
    const get = watchProfiles(host, seed)
    req.mockResolvedValue({ events: [], eose: false })
    expect(await get(a)).toBe('old@example.com')
    expect(await get(a)).toBe('old@example.com')
    expect(req).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(30_000)
    req.mockResolvedValue({ events: [profile(undefined, 200)], eose: true })
    expect(await get(a)).toBeNull()
    p.set('table.live', false)
    expect(await get(a)).toBeNull()
    p.set('table.live', true)
    req.mockResolvedValue({ events: [profile('https://bad.example/path', 200, operator)], eose: true })
    expect(await get(c)).toBeNull()
  })

  it('falls back to live lookup for an older seed, using only the test relay when configured', async () => {
    vi.stubGlobal('location', { search: '?nw-test-relay=ws%3A%2F%2F127.0.0.1%3A12345' })
    const { lud16: _, ...old } = seed
    req.mockResolvedValue({ events: [profile('monitor@example.org')], eose: true })
    expect(await watchProfiles(host, old)(a)).toBe('monitor@example.org')
    expect(req.mock.calls.map(([url]) => url)).toEqual(['ws://127.0.0.1:12345'])
  })
})
