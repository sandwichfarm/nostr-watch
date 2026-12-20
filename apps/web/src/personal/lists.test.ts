import { describe, expect, it, vi } from 'vitest'
import type { Event } from 'nostr-tools/pure'
import {
  BLOCKED,
  deletion,
  FAVORITES,
  listKey,
  listsFrom,
  listTemplate,
  newSet,
  PRIVATE,
  relayEntries,
  RELAYS,
  SET,
  STANDARD,
  unlock,
  withRelay,
  withRelays,
  withoutRelay,
} from './lists.ts'

const owner = 'a'.repeat(64)
const one = 'wss://one.example'
const two = 'wss://two.example'
const event = (kind: number, tags: string[][], content = ''): Event => ({
  id: '1'.repeat(64),
  pubkey: owner,
  kind,
  tags,
  content,
  sig: '',
  created_at: 1,
})

describe('relay list editing', () => {
  it('adds a whole selection once, preserving access, extensions, and the original list', async () => {
    const list = listsFrom([event(RELAYS, [['r', one, 'read', 'extra']])]).find((l) => l.kind === RELAYS)!
    const next = withRelays(list, [one, two, 'WSS://TWO.example:443/'], 'write')
    expect(list.entries).toEqual([{ url: one, access: 'read' }])
    expect((await listTemplate(next, owner, 2)).tags).toEqual([
      ['r', one, 'read', 'extra'],
      ['r', two, 'write'],
    ])
    const favorites = listsFrom([]).find((l) => l.identifier === FAVORITES)!
    expect(withRelays(favorites, [one, two], 'write').entries.map((e) => e.access)).toEqual(['both', 'both'])
    expect(() => withRelays(list, [two, 'https://invalid.example'])).toThrow()
  })

  it('always provides the standard lists including one immutable Favorites coordinate', async () => {
    const lists = listsFrom([
      event(SET, [
        ['d', 'favorites'],
        ['title', 'Different name'],
        ['relay', one],
      ]),
      event(SET, [
        ['d', 'club'],
        ['title', 'Favorites'],
      ]),
      event(SET, []),
      event(0, []),
    ])
    expect(lists.filter((l) => !l.custom).map((l) => l.kind)).toEqual(STANDARD.map((l) => l.kind))
    expect(lists.filter((l) => l.name === FAVORITES)).toHaveLength(1)
    const favorites = lists.find((l) => l.name === FAVORITES)!
    expect(favorites).toMatchObject({
      key: '30002:favorites',
      custom: false,
      entries: [{ url: one, access: 'both' }],
    })
    expect(() => deletion(favorites, owner, 1)).toThrow(/custom/)
    for (const name of [
      'favorites',
      ' Favorites ',
      'ＦＡＶＯＲＩＴＥＳ',
      '',
      'a'.repeat(81),
      'club',
      'inbox relays',
    ])
      expect(() => newSet(name, lists)).toThrow()
    expect((await listTemplate(withRelay(favorites, two), owner, 2)).tags).toContainEqual(['d', 'favorites'])
    expect(lists.find((l) => l.kind === BLOCKED)!.entries).toEqual([])
  })

  it('merges access markers, updates in place, and retains extension tags and encrypted content', async () => {
    const source = event(
      RELAYS,
      [
        ['r', one + '/', 'read', 'vendor'],
        ['r', one, 'write'],
        ['r', 'unrecognized'],
        ['client', 'other'],
      ],
      'opaque',
    )
    const list = listsFrom([source]).find((l) => l.kind === RELAYS)!
    expect(list.entries).toEqual([{ url: one, access: 'both' }])
    const changed = withRelay(withRelay(list, 'WSS://ONE.example:443', 'write'), two, 'read')
    expect(list.entries).toEqual([{ url: one, access: 'both' }])
    expect(await listTemplate(changed, owner, 4)).toEqual({
      tags: [
        ['r', 'unrecognized'],
        ['client', 'other'],
        ['r', one, 'write', 'vendor'],
        ['r', two, 'read'],
      ],
      content: 'opaque',
      created_at: 4,
      kind: RELAYS,
    })
    expect(withoutRelay(changed, one).entries).toEqual([{ url: two, access: 'read' }])
    expect(() => withRelay(list, 'https://not-a-relay.example')).toThrow()
    expect(() => withRelay(list, 'wss://secret@relay.example')).toThrow()
    expect(() => withRelay(list, 'wss://relay.example:65536')).toThrow()
    expect(
      relayEntries(BLOCKED, [
        ['relay', one + ':00443/'],
        ['relay', one],
      ]),
    ).toEqual([{ url: one, access: 'both' }])
    expect(
      relayEntries(10050, [
        ['relay', one],
        ['relay', one + '/'],
        ['r', two],
      ]),
    ).toEqual([{ url: one, access: 'both' }])
    const feed = listsFrom([
      event(10012, [
        ['a', '30002:key:set'],
        ['relay', one, 'extension'],
      ]),
    ]).find((l) => l.kind === 10012)!
    expect((await listTemplate(withRelay(feed, two), owner, 2)).tags).toEqual([
      ['a', '30002:key:set'],
      ['relay', one, 'extension'],
      ['relay', two],
    ])
  })

  it('renames a custom set without orphaning the original identifier and targets only that set for deletion', async () => {
    const draft = newSet('My Relays', listsFrom([]))
    expect(draft.key).toBe(listKey(SET, 'my-relays'))
    const e = event(SET, [
      ['d', draft.identifier],
      ['title', draft.name],
      ['description', 'notes'],
      ['relay', one],
    ])
    const saved = listsFrom([e]).find((l) => l.custom)!
    expect((await listTemplate({ ...saved, name: 'Renamed' }, owner, 5)).tags).toEqual([
      ['d', 'my-relays'],
      ['title', 'Renamed'],
      ['description', 'notes'],
      ['relay', one],
    ])
    expect(deletion(saved, owner, 5)).toMatchObject({
      kind: 5,
      created_at: 5,
      tags: [
        ['a', `30002:${owner}:my-relays`],
        ['e', e.id],
        ['k', '30002'],
      ],
    })
    expect(() => deletion(saved, 'other', 5)).toThrow()
    await expect(listTemplate({ ...saved, name: 'favorites' }, owner, 5)).rejects.toThrow()
    await expect(listTemplate({ ...saved, kind: 30166 }, owner, 5)).rejects.toThrow()
    await expect(listTemplate({ ...saved, identifier: 'favorites' }, owner, 5)).rejects.toThrow()
  })

  it('requires explicit decryption and re-encryption to the owner and never places private URLs in tags', async () => {
    const encrypted = event(
      PRIVATE,
      [
        ['relay', 'wss://ignored.example'],
        ['client', 'test'],
      ],
      'sealed',
    )
    const list = listsFrom([encrypted]).find((l) => l.kind === PRIVATE)!
    expect(list.entries).toEqual([])
    await expect(unlock(list, owner)).rejects.toThrow(/NIP-44/)
    const cipher = {
      decrypt: vi.fn(async () =>
        JSON.stringify([
          ['relay', one],
          ['custom', 'x'],
        ]),
      ),
      encrypt: vi.fn(async () => 'encrypted'),
    }
    await expect(listTemplate(list, owner, 9, cipher)).rejects.toThrow(/unlock/)
    const opened = await unlock(list, owner, cipher)
    expect(cipher.decrypt).toHaveBeenCalledWith(owner, 'sealed')
    expect(opened.entries).toEqual([{ url: one, access: 'both' }])
    const t = await listTemplate(withRelay(opened, two), owner, 9, cipher)
    expect(t).toEqual({ kind: PRIVATE, created_at: 9, tags: [['client', 'test']], content: 'encrypted' })
    expect(cipher.encrypt).toHaveBeenCalledWith(
      owner,
      JSON.stringify([
        ['custom', 'x'],
        ['relay', one],
        ['relay', two],
      ]),
    )
    await expect(unlock(list, owner, { ...cipher, decrypt: async () => '[["relay",4]]' })).rejects.toThrow(
      /read/,
    )
    await expect(
      listTemplate(opened, owner, 9, { ...cipher, encrypt: async (_, plain) => plain }),
    ).rejects.toThrow(/encrypt/)
  })
})
