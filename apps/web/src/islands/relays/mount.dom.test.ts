import { describe, expect, it, vi } from 'vitest'
import { mountRelaysIslands } from './mount.ts'
import { liveRelaysOf, parseCvm } from '../../sources/browser-config.ts'

const row = {
  url: 'wss://a.example/',
  state: 'online',
  rtt: { open: 10, read: 20, write: null },
  nips: [1, 11],
  seenBy: 2,
  lastSeen: 1,
}
const fake = (body: unknown) => (async () => ({ json: async () => body })) as unknown as typeof fetch

describe('relays mount', () => {
  it('parses live relay lists', () => {
    expect(liveRelaysOf('wss://a.b, ws://c.d,wss://e.f/x,wss://g.h/')).toEqual(['wss://a.b', 'wss://g.h/'])
    expect(liveRelaysOf(undefined)).toEqual([])
  })
  it('parses the cvm server, refusing a malformed one', () => {
    const pk = 'a'.repeat(64)
    expect(parseCvm(`${pk},wss://a.b,wss://c.d`)).toEqual({ pubkey: pk, relays: ['wss://a.b', 'wss://c.d'] })
    expect(parseCvm(`${pk},http://a.b`)).toBeUndefined()
    expect(parseCvm('nope,wss://a.b')).toBeUndefined()
    expect(parseCvm(undefined)).toBeUndefined()
  })
  it('mounts once from the data twin and skips bad sources', async () => {
    document.body.innerHTML =
      '<div data-relays-island data-src="data.json">static</div><div data-relays-island data-src="https://evil/x"></div>'
    expect(await mountRelaysIslands(document, fake({ data: [row] }))).toBe(1)
    expect(document.querySelector('.app-head .app-title')).not.toBeNull()
    expect(await mountRelaysIslands(document, fake({ data: [row] }))).toBe(0)
    document.body.innerHTML = '<div data-relays-island>static</div>'
    expect(await mountRelaysIslands(document, fake({ data: [] }))).toBe(0)
    expect(
      await mountRelaysIslands(document, (async () => {
        throw new Error('x')
      }) as unknown as typeof fetch),
    ).toBe(0)
    expect(document.body.textContent).toBe('static')
  })
  it('reuses a matching build across visits and refetches when the snapshot changes', async () => {
    const visit = (at: number) => {
      document.body.innerHTML = `<div data-relays-island data-snapshot-at="${at}">static</div>`
    }
    const at = 1_790_000_000
    const load = vi.fn(fake({ snapshotAt: at, data: [row] }))
    visit(at)
    expect(await mountRelaysIslands(document, load)).toBe(1)
    visit(at)
    expect(await mountRelaysIslands(document, load)).toBe(1)
    expect(load).toHaveBeenCalledTimes(1)
    visit(at + 1)
    expect(await mountRelaysIslands(document, load)).toBe(1)
    // The CDN returned an old twin. Don't cache it under the new timestamp.
    visit(at + 1)
    expect(await mountRelaysIslands(document, load)).toBe(1)
    expect(load).toHaveBeenCalledTimes(3)
  })
})
