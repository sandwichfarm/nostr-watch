import { describe, expect, it } from 'vitest'
import { getSnapshot } from '../data/snapshot.ts'
import { homeCopy, monitorsCopy, operatorsCopy, relayCopy, relaysCopy, softwareCopy } from './copy.ts'
import { RELAY_TABS } from './routes.ts'

const snap = getSnapshot()
const network = { ...snap.network, online: 98_765, relays: 99_999, monitors: 9_999 }
const relay = {
  ...snap.relays[0]!,
  url: 'wss://relay.test/',
  host: 'relay.test',
  proto: 'wss' as const,
  state: 'online' as const,
  name: null,
  description: 'A small relay.',
  software: { url: null, family: 'strfry', version: '1' },
  cc: 'DE',
  country: 'Germany',
  isp: 'Example Hosting',
  nips: [1],
  seenBy: 9,
  uptime30d: 99.8,
  rtt: { open: 1234, read: 1, write: null },
}

describe('section copy', () => {
  it('fits a title and a description even with large counts', () => {
    const all = [
      homeCopy(network),
      relaysCopy(network),
      monitorsCopy(9_999),
      operatorsCopy(99_999),
      softwareCopy(9_999),
    ]
    for (const { title, description } of all) {
      expect(`${title} · nostr.watch`.length, title).toBeLessThanOrEqual(60)
      expect(description.length, description).toBeLessThanOrEqual(160)
      expect(description.length, description).toBeGreaterThanOrEqual(90)
    }
  })
  it('carries the live counts', () => {
    expect(homeCopy(network).description).toMatch(/^98,765 of 99,999 nostr relays online, measured by 9,999/)
  })
})

describe('relay copy', () => {
  it('leads with the relay’s own description, then what was measured', () => {
    expect(relayCopy(relay, '')).toEqual({
      title: 'relay.test · nostr relay status & uptime',
      description:
        'relay.test: A small relay. A nostr relay running strfry in Germany: online, 1,234 ms to open, 99.8% uptime over 30 days.',
    })
  })
  it('names the relay in the title and description when its name says more than the host', () => {
    const named = relayCopy({ ...relay, name: 'Small Relay' }, '')
    expect(named.title).toBe('Small Relay (relay.test) · nostr relay status & uptime')
    expect(named.description).toMatch(/^Small Relay \(relay\.test\): A small relay\. /)
    for (const name of ['relay.test', 'Unnamed nostr-rs-relay', 'relay', ''])
      expect(relayCopy({ ...relay, name }, '').title).toMatch(/^relay\.test /)
  })
  it('uses a generated summary only when the relay has no description', () => {
    const blurb = 'relay.test is an open nostr relay running strfry in Germany with search and auth support.'
    expect(relayCopy({ ...relay, description: null }, '', { blurb }).description).toBe(blurb)
    expect(relayCopy(relay, '', { blurb }).description).not.toBe(blurb)
  })
  it('differs on every tab and stays within the limit', () => {
    const tabs = RELAY_TABS.map((t) => relayCopy({ ...relay, description: 'x '.repeat(400) }, t.sub))
    expect(new Set(tabs.map((c) => c.title)).size).toBe(RELAY_TABS.length)
    expect(new Set(tabs.map((c) => c.description)).size).toBe(RELAY_TABS.length)
    for (const c of tabs) expect(c.description.length).toBeLessThanOrEqual(160)
  })
  it('leaves out what is unknown', () => {
    const bare = {
      ...relay,
      description: null,
      cc: null,
      country: null,
      isp: null,
      uptime30d: null,
      software: { url: null, family: null, version: null },
      rtt: { open: null, read: null, write: null },
    }
    expect(relayCopy(bare, '').description).toBe('relay.test is a nostr relay: online.')
    expect(relayCopy(bare, '', { blurb: null }).description).toBe('relay.test is a nostr relay: online.')
    for (const t of RELAY_TABS) expect(relayCopy(bare, t.sub).description).not.toMatch(/null|undefined|—/)
  })
  it('uses everyday country names and ends sentences once', () => {
    const nl = { ...relay, cc: 'NL', country: 'Netherlands, Kingdom of the', isp: 'Example, Inc.' }
    expect(relayCopy(nl, '').description).toContain(' in the Netherlands: online')
    expect(relayCopy(nl, 'geo').description).toContain(': the Netherlands, hosted by Example, Inc. Map')
    expect(relayCopy({ ...nl, cc: null, country: 'Atlantis' }, '').description).toContain(' in Atlantis: ')
  })
  it('names the scheme of a ws relay', () => {
    expect(relayCopy({ ...relay, proto: 'ws' }, '').title).toMatch(/^ws:\/\/relay\.test /)
  })
})
