import { describe, expect, it } from 'vitest'
import { getSnapshot } from '../data/snapshot.ts'
import { searchData } from './build.ts'
import { toSearchData, type SearchData } from './data.ts'
import { createSearch } from './engine.ts'

const pk = (c: string) => c.repeat(64)
const np = (c: string) => `npub1${c.repeat(58)}`
// alice runs two strfry relays (one in DE with NIP-42) and a haven; bob runs one strfry; nobody claims the last
const data: SearchData = {
  v: 1,
  operators: [
    [pk('a'), np('a'), 'alice', 'alice@example.com'],
    [pk('b'), np('b'), null, null],
  ],
  software: [
    ['strfry', 'strfry'],
    ['haven', 'haven'],
    ['nostr-rs-relay', 'nostr-rs-relay'],
  ],
  relays: [
    ['wss://one.example.com/', 'One', 0, 0, 'DE', 0, [1, 11, 42]],
    ['wss://two.example.com/', null, 0, 0, 'US', 0, [1, 11]],
    ['wss://haven.alice.example/', 'Alice outbox', 1, 0, 'US', 1, [1, 42]],
    ['wss://bob.example.net/', 'strfry default', 0, 1, 'DE', 2, [1]],
    ['ws://plain.example.org/inbox', null, 2, -1, null, 0, []],
    ...Array.from({ length: 12 }, (_, i): SearchData['relays'][number] => [
      `wss://n${i}.strfry.example/`,
      null,
      0,
      -1,
      'FR',
      0,
      [1],
    ]),
  ],
}
const search = createSearch(data)
const shape = (q: string) =>
  search(q).groups.map((g) => [g.kind, g.label, g.total, g.hits.map((h) => h.title)] as const)

describe('site search', () => {
  it('nothing typed, nothing found', () => {
    expect(search('').groups).toEqual([])
    expect(search('zzzqqq').groups).toEqual([])
  })

  it('a software name: the software, then the relays that run it, then relays that only mention it', () => {
    const r = search('strfry')
    expect(r.groups.map((g) => [g.kind, g.label, g.total])).toEqual([
      ['software', 'software', 1],
      ['relay', 'relays running strfry', 15],
      ['relay', 'relays', 0 + r.groups[2]!.total],
    ])
    expect(r.groups[0]!.hits[0]).toMatchObject({
      kind: 'software',
      title: 'strfry',
      meta: '15 relays',
      href: '/software/strfry/',
    })
    expect(r.groups[1]!.hits).toHaveLength(8)
    expect(r.groups[1]!.hits[0]).toMatchObject({
      kind: 'relay',
      title: 'one.example.com',
      sub: 'One',
      meta: 'strfry · DE',
      state: 'online',
      href: '/relays/wss/one.example.com/',
    })
    expect(r.groups[1]!.more).toEqual({
      id: 'more-s0',
      label: 'all 15 relays running strfry',
      href: '/software/strfry/',
    })
    // a relay is listed once
    const ids = r.groups.flatMap((g) => g.hits.map((h) => h.id))
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('an npub or hex key: the operator, then every relay they operate', () => {
    for (const q of [np('a'), pk('a'), np('a').slice(0, 12), pk('a').slice(0, 8), np('a').toUpperCase()]) {
      expect(shape(q), q).toEqual([
        ['operator', 'operator', 1, ['alice']],
        [
          'relay',
          'relays operated by alice',
          3,
          ['one.example.com', 'two.example.com', 'haven.alice.example'],
        ],
      ])
    }
    expect(search(np('a')).groups[0]!.hits[0]).toMatchObject({
      sub: 'alice@example.com',
      meta: '3 relays',
      href: `/operators/${np('a')}/`,
    })
    // an operator without a profile goes by a short npub
    expect(shape(pk('b'))[0]![3]).toEqual(['npub1bbbbb…bbbb'])
    expect(search(np('c')).groups).toEqual([])
  })

  it('an operator by name or NIP-05', () => {
    expect(shape('alice')[0]).toEqual(['operator', 'operator', 1, ['alice']])
    expect(shape('alice')[1]![1]).toBe('relays operated by alice')
    expect(shape('alice@example.com')[0]![3]).toEqual(['alice'])
  })

  it('a relay by host, by part of it, by name, and by address', () => {
    expect(shape('one.example.com')[0]).toEqual(['relay', 'relays', 1, ['one.example.com']])
    expect(shape('wss://one.example.com')).toEqual([['relay', 'relays', 1, ['one.example.com']]])
    expect(shape('outbox')[0]![3]).toEqual(['haven.alice.example'])
    expect(shape('plain')[0]![3]).toEqual(['ws://plain.example.org/inbox'])
    expect(search('plain').groups[0]!.hits[0]!.href).toBe('/relays/ws/plain.example.org/inbox/')
  })

  it('an address nobody reported can be looked up', () => {
    for (const q of ['wss://new.example.io', 'new.example.io']) {
      const [g] = search(q).groups
      expect(g!.hits, q).toEqual([
        {
          id: 'lookup',
          kind: 'relay',
          title: 'new.example.io',
          sub: 'look this relay up now',
          meta: '',
          href: '/relays/_/?url=wss%3A%2F%2Fnew.example.io',
        },
      ])
    }
  })

  it('tolerates a typo and matches a prefix', () => {
    expect(shape('strfy')[0]![3]).toEqual(['strfry'])
    expect(shape('hav')[0]).toEqual(['software', 'software', 1, ['haven']])
    expect(shape('nostr-rs')[0]![3]).toEqual(['nostr-rs-relay'])
  })

  it('among names that start alike, the one with more relays leads; the exact name always wins', () => {
    const many = createSearch({
      ...data,
      software: [...data.software, ['nostrfy', 'nostrfy'], ['nostr', 'nostr']],
      relays: [
        ...data.relays,
        ['wss://x.example/', null, 2, -1, null, 0, []],
        ['wss://y.example/', null, 3, -1, null, 0, []],
        ['wss://z.example/', null, 4, -1, null, 0, []],
      ],
    })
    expect(many('nost').groups[0]!.hits.map((h) => h.title)).toEqual(['nostr-rs-relay', 'nostrfy', 'nostr'])
    expect(many('nostr').groups[0]!.hits.map((h) => h.title)).toEqual(['nostr', 'nostr-rs-relay', 'nostrfy'])
    expect(many('nostrfy').groups[0]!.hits[0]!.title).toBe('nostrfy')
  })

  it('one operator brings every relay they operate', () => {
    const big = createSearch({
      ...data,
      relays: Array.from({ length: 14 }, (_, i): SearchData['relays'][number] => [
        `wss://r${i}.example/`,
        null,
        0,
        0,
        null,
        0,
        [],
      ]),
    })
    for (const q of [np('a'), 'alice']) {
      const g = big(q).groups[1]!
      expect(g).toMatchObject({ label: 'relays operated by alice', total: 14 })
      expect(g.hits).toHaveLength(14)
      expect(g.more).toBeUndefined()
    }
  })

  it('operators: software lists the operators that run it, most relays first', () => {
    for (const q of ['operators: strfry', 'operator:strfry', 'ops: strfry', 'op:strfry', 'o: strfry']) {
      const r = search(q)
      expect(r.groups[0], q).toMatchObject({ kind: 'operator', label: 'operators running strfry', total: 2 })
      expect(r.groups[0]!.hits.map((h) => [h.title, h.meta])).toEqual([
        ['alice', '2 relays on strfry'],
        ['npub1bbbbb…bbbb', '1 relay on strfry'],
      ])
      expect(r.groups.every((g) => g.kind === 'operator')).toBe(true)
    }
  })

  it('operators: also finds operators by name and by their relay', () => {
    expect(shape('o: alice')).toEqual([['operator', 'operators', 1, ['alice']]])
    expect(shape('o: bob.example.net')).toEqual([
      ['operator', 'operator of bob.example.net', 1, ['npub1bbbbb…bbbb']],
    ])
    expect(shape('o:')).toEqual([['operator', 'operators', 2, ['alice', 'npub1bbbbb…bbbb']]])
  })

  it('relays: lists relays by name, by operator and by software', () => {
    expect(shape('r: alice')).toEqual([
      ['relay', 'relays', 1, ['haven.alice.example']],
      ['relay', 'relays operated by alice', 2, ['one.example.com', 'two.example.com']],
    ])
    expect(shape('relays: haven')).toEqual([['relay', 'relays', 1, ['haven.alice.example']]])
    expect(search('r: strfry').groups.at(-1)).toMatchObject({ label: 'relays running strfry' })
    expect(search('r:').groups[0]).toMatchObject({ label: 'relays', total: 17 })
  })

  it('software: lists software by name, by operator and by relay', () => {
    expect(shape('s: alice')).toEqual([['software', 'software run by alice', 2, ['strfry', 'haven']]])
    expect(search('s: alice').groups[0]!.hits[0]!.meta).toBe('2 relays of theirs')
    expect(shape('sw: one.example.com')).toEqual([['software', 'software on one.example.com', 1, ['strfry']]])
    expect(shape('software:')[0]![3]).toEqual(['strfry', 'haven', 'nostr-rs-relay'])
  })

  it('filters narrow the relays, and what is found through them', () => {
    expect(shape('nip:42')).toEqual([['relay', 'relays', 2, ['one.example.com', 'haven.alice.example']]])
    expect(shape('cc:de nip:42')).toEqual([['relay', 'relays', 1, ['one.example.com']]])
    expect(search('o: strfry cc:de').groups[0]!.hits.map((h) => [h.title, h.meta])).toEqual([
      ['alice', '1 relay on strfry'],
      ['npub1bbbbb…bbbb', '1 relay on strfry'],
    ])
    expect(shape('s: nip:42')).toEqual([['software', 'software', 2, ['strfry', 'haven']]])
    const r = search('strfry cc:fr')
    expect(r.groups[1]).toMatchObject({ label: 'relays running strfry', total: 12 })
    expect(r.groups[1]!.hits).toHaveLength(12)
    expect(r.groups[1]!.more).toBeUndefined()
    expect(search('haven cc:de').groups).toEqual([])
  })

  it('works over the build fixture, through the file a browser fetches', () => {
    const snap = getSnapshot()
    const built = toSearchData(JSON.parse(JSON.stringify(searchData(snap))))!
    expect(built.relays).toHaveLength(snap.relays.length)
    expect(built.operators).toHaveLength(snap.operators.length)
    const s = createSearch(built)
    const top = snap.software[0]!
    const r = s(top.family)
    expect(r.groups[0]!.hits[0]).toMatchObject({
      kind: 'software',
      title: top.family,
      meta: `${top.relays} relays`,
    })
    expect(r.groups[1]!.total).toBe(top.relays)
    // the busiest family leads the names that start the same way
    const start = top.family.slice(0, 3)
    const alike = snap.software.filter((x) => x.family.toLowerCase().startsWith(start))
    expect(s(start).groups[0]!.hits[0]!.title).toBe(alike.sort((x, y) => y.relays - x.relays)[0]!.family)
    expect(s('nost').groups[0]!.hits[0]!.title).toBe('nostr-rs-relay')
    const op = snap.operators[0]!
    const o = s(op.pubkey)
    expect(o.groups[0]!.hits).toHaveLength(1)
    expect(o.groups[1]!.total).toBe(snap.relays.filter((x) => x.operator === op.pubkey).length)
  })
})

describe('search data', () => {
  it('refuses a file that is not search data', () => {
    for (const v of [null, 1, 'x', [], {}, { v: 2, relays: [], operators: [], software: [] }])
      expect(toSearchData(v)).toBeNull()
  })

  it('drops what it cannot trust and keeps the indexes straight', () => {
    const d = toSearchData({
      v: 1,
      operators: [['nope', 'npub1x', 'bad', null], data.operators[0], 'x'],
      software: [
        ['evil', '../x'],
        ['strfry', 'strfry'],
      ],
      relays: [
        ['https://not-a-relay.example/', null, 0, 0, null, 0, []],
        ['wss://a.example/', 7, 1, 1, 'de', 9, [1, 'x', -2, 42]],
        ['wss://b.example/', 'B', 0, 0, 'DEU', 0, null],
        ['wss://c.example/', 'C', 5, 5, null, 1, []],
        'x',
      ],
    })!
    expect(d.operators).toEqual([['', '', null, null], data.operators[0]])
    expect(d.software).toEqual([
      ['', ''],
      ['strfry', 'strfry'],
    ])
    expect(d.relays).toEqual([
      ['wss://a.example/', null, 1, 1, 'DE', 2, [1, 42]],
      ['wss://b.example/', 'B', -1, -1, null, 0, []],
      ['wss://c.example/', 'C', -1, -1, null, 1, []],
    ])
    // blank rows are never results
    expect(createSearch(d)('o:').groups[0]!.total).toBe(1)
    expect(createSearch(d)('s:').groups[0]!.total).toBe(1)
  })
})
