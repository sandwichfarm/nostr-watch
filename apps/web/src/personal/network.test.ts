import { describe, expect, it } from 'vitest'
import { finalizeEvent, generateSecretKey, type Event } from 'nostr-tools/pure'
import { followsOf, NetworkIndex, person, verified } from './network.ts'

const me = '0'.repeat(64),
  a = 'a'.repeat(64),
  b = 'b'.repeat(64),
  c = 'c'.repeat(64)
const one = 'wss://one.example',
  two = 'wss://two.example',
  three = 'wss://three.example'
const event = (
  pubkey: string,
  kind: number,
  tags: string[][],
  content = '',
  created_at = 1,
  id = a,
): Event => ({ pubkey, kind, tags, content, created_at, id, sig: '' })

describe('personal network', () => {
  it('accepts only valid, signed events by the requested keys and kinds and bounds future timestamps', () => {
    const key = generateSecretKey()
    const e = finalizeEvent(
      { kind: 3, created_at: Math.floor(Date.now() / 1000), tags: [['p', a]], content: '' },
      key,
    )
    const authors = new Set([e.pubkey])
    expect(verified(e, authors, [3])).toBe(true)
    expect(verified(e, new Set([a]), [3])).toBe(false)
    expect(verified(e, authors, [0])).toBe(false)
    expect(verified({ ...JSON.parse(JSON.stringify(e)), content: 'altered' }, authors, [3])).toBe(false)
    const future = finalizeEvent({ kind: 3, created_at: e.created_at + 1000, content: '', tags: [] }, key)
    expect(verified(future, authors, [3])).toBe(false)
  })
  it('deduplicates follows, relay users and NIP-65 coverage, with blocks and contact hints applied', () => {
    const index = new NetworkIndex(me)
    const contacts = event(me, 3, [
      ['p', me],
      ['p', a],
      ['p', a],
      ['p', 'bad'],
      ['p', b],
      ['p', c, three],
    ])
    expect(followsOf(contacts)).toEqual([a, b, c])
    for (const e of [
      contacts,
      event(
        me,
        0,
        [],
        JSON.stringify({ name: 'Rowan', display_name: 'Rowan A', picture: 'https://example.com/a.png' }),
      ),
      event(me, 10002, [
        ['r', one, 'write'],
        ['r', two, 'read'],
      ]),
      event(me, 10006, [['relay', 'wss://blocked.example']]),
      event(me, 10013, [['relay', 'wss://private.example']], 'sealed'),
      event(a, 0, [], JSON.stringify({ name: 'A', picture: 'https://127.0.0.1/p.png' })),
      event(a, 10002, [
        ['r', one + '/'],
        ['r', two, 'read'],
        ['r', 'wss://blocked.example'],
      ]),
      event(a, 10050, [['relay', one]]),
      event(b, 10002, [
        ['r', one, 'write'],
        ['r', two, 'read'],
      ]),
      event(b, 30002, [
        ['d', 'other'],
        ['relay', two],
      ]),
    ])
      index.ingest(e)
    const n = index.view()
    expect(n.profile).toMatchObject({ name: 'Rowan A', picture: 'https://example.com/a.png' })
    expect(n.relays.map((r) => r.url)).toEqual([one, two, three])
    expect(n.resolved).toBe(2)
    expect(n.covered).toBe(1)
    expect(n.relays[0]).toMatchObject({ readers: 1, writers: 2, additional: 0 })
    expect(n.relays[0]!.users.map((p) => p.pubkey)).toEqual([a, b])
    expect(n.relays[0]!.users[0]!.picture).toBeUndefined()
    expect(n.relays[1]).toMatchObject({ readers: 2, writers: 0, additional: 1 })
    expect(n.relays[2]!.users[0]?.pubkey).toBe(c)
    index.keepFollows([a])
    expect(index.events(b)).toHaveLength(0)
    expect(index.events()).toHaveLength(5)
  })
  it('uses the newest version and the lower id at the same second, with owner-only tombstones', () => {
    const index = new NetworkIndex(me)
    const set = (at: number, id: string) => event(me, 30002, [['d', 'club']], '', at, id)
    index.ingest(set(5, b))
    index.ingest(set(4, a))
    index.ingest(set(5, a))
    index.ingest(event(b, 5, [['e', a]], '', 6))
    expect(index.events().map((e) => e.id)).toEqual([a])
    index.ingest(event(me, 5, [['a', `30002:${me}:club`]], '', 6))
    expect(index.events()).toEqual([])
    index.ingest(set(7, c))
    expect(index.events().map((e) => e.id)).toEqual([c])
    index.ingest(event(me, 5, [['e', c]], '', 8))
    expect(index.events()).toEqual([])
  })
  it('uses legacy contact relay hints only until NIP-65 is available and tolerates malformed profiles', () => {
    const index = new NetworkIndex(me)
    index.ingest(event(me, 3, [], JSON.stringify({ [one]: {}, 'not a relay': {} })))
    expect(index.view().relays[0]?.mine).toEqual(['contacts'])
    index.ingest(event(me, 10002, [['r', two]]))
    expect(index.view().relays.map((r) => r.url)).toEqual([two])
    expect(person(a, event(a, 0, [], 'bad json')).name).toBe('aaaaaaaa…aaaa')
    expect(person(a, event(a, 0, [], '{"name":"a","picture":"javascript:bad"}')).picture).toBeUndefined()
  })
})
