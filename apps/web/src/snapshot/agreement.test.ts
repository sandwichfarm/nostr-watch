import { describe, expect, it } from 'vitest'
import { factsOf } from './agreement'
import { aggregate } from './aggregate'
import type { RawEvent } from './schema'

const pk = (c: string) => c.repeat(64)
const op = 'f'.repeat(64)
let n = 0
const ev = (kind: number, pubkey: string, tags: string[][], content = '', created_at = 1_000): RawEvent => ({
  id: (n++).toString(16).padStart(64, '0'),
  kind,
  pubkey,
  created_at,
  tags,
  content,
  sig: '0'.repeat(128),
})
const announce = (p: string) => ev(10166, p, [['frequency', '3600']])

describe('factsOf', () => {
  it('reads the facts a report states from its tags', () => {
    const f = factsOf(
      ev(30166, pk('a'), [
        ['d', 'wss://r/'],
        ['rtt-open', '120'],
        ['p', op],
        ['N', '11'],
        ['N', '1'],
        ['R', '!payment'],
        ['R', 'auth'],
        ['s', 'https://github.com/hoytech/strfry.git'],
        ['l', '1.0.4', 'nip11.version'],
        ['n', 'clearnet'],
        ['l', 'AS13335 Cloudflare, Inc.', 'host.as'],
        ['l', 'NL', 'countryCode'],
      ]),
    )
    expect(f).toEqual({
      open: 120,
      owner: op,
      nips: '1,11',
      restrictions: '!payment,auth',
      software: 'https://github.com/hoytech/strfry',
      version: '1.0.4',
      network: 'clearnet',
      asn: 'as13335',
      country: 'NL',
    })
  })
  it('falls back to the NIP-11 document in the content, and leaves out what neither states', () => {
    const f = factsOf(
      ev(
        30166,
        pk('a'),
        [['d', 'wss://r/']],
        JSON.stringify({
          pubkey: op,
          contact: ' Admin@R.example ',
          supported_nips: [1, 11, 1],
          limitation: { auth_required: true, payment_required: false, max_subscriptions: 20 },
          fees: { admission: [{ amount: 1000, unit: 'msats' }] },
        }),
      ),
    )
    expect(f.owner).toBe(op)
    expect(f.contact).toBe('admin@r.example')
    expect(f.nips).toBe('1,11')
    expect(f.restrictions).toBe('!payment,auth')
    expect(f.limits).toBe('[["auth_required",true],["max_subscriptions",20],["payment_required",false]]')
    expect(f.fees).toMatch(/^admission:/)
    expect('open' in f || 'software' in f || 'country' in f).toBe(false)
  })
})

describe('aggregate › monitor agreement', () => {
  it('tallies every monitor’s facts against the others on the same relays', () => {
    const [a, b, c] = [pk('a'), pk('b'), pk('c')]
    const report = (p: string, open: string, owner: string) =>
      ev(30166, p, [
        ['d', 'wss://r/'],
        ['rtt-open', open],
        ['p', owner],
        ['N', '1'],
      ])
    const s = aggregate(
      [
        announce(a),
        announce(b),
        announce(c),
        report(a, '100', op),
        report(b, '110', op),
        report(c, '900', pk('e')),
      ],
      {
        history: false,
      },
    )
    const by = Object.fromEntries(s.monitors.map((m) => [m.pubkey, m.agreement]))
    // a: 100 ms against the others' median 505 (−80%); its owner ties with one of the two others
    expect(by[a]).toEqual({ open: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], owner: [1, 1, 0], nips: [1, 1, 1] })
    // c: 900 ms against 105 (+757%); its owner matches neither
    expect(by[c]).toEqual({ open: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1], owner: [0, 1, 0], nips: [1, 1, 1] })
  })
})
