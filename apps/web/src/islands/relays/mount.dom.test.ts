import { describe, expect, it } from 'vitest'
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
})
