import { describe, expect, it } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { ngitAddress, readNgit } from './ngit'
import type { RawEvent } from './schema'

const sk = generateSecretKey()
const pk = getPublicKey(sk)
const npub = nip19.npubEncode(pk)
const sign = (kind: number, tags: string[][], created_at: number) =>
  finalizeEvent({ kind, tags, content: '', created_at }, sk) as unknown as RawEvent

describe('ngitAddress', () => {
  it('reads gitworkshop.dev pages and nostr:// remotes', () => {
    expect(ngitAddress('https://gitworkshop.dev/danconwaydev.com/ngit-grasp')).toEqual({
      pubkey: null,
      nip05: 'danconwaydev.com',
      identifier: 'ngit-grasp',
      relays: [],
    })
    expect(ngitAddress('https://gitworkshop.dev/girino@girino.org/broadcast-relay')?.nip05).toBe(
      'girino@girino.org',
    )
    expect(ngitAddress(`https://gitworkshop.dev/${npub}/relay.ngit.dev/repo`)).toEqual({
      pubkey: pk,
      nip05: null,
      identifier: 'repo',
      relays: ['wss://relay.ngit.dev'],
    })
    expect(ngitAddress(`nostr://${npub}/repo`)?.pubkey).toBe(pk)
    const naddr = nip19.naddrEncode({ kind: 30617, pubkey: pk, identifier: 'x', relays: ['wss://r.example'] })
    expect(ngitAddress(`https://gitworkshop.dev/${naddr}`)).toEqual({
      pubkey: pk,
      nip05: null,
      identifier: 'x',
      relays: ['wss://r.example'],
    })
  })
  it('refuses other hosts and malformed paths', () => {
    for (const u of [
      'https://github.com/a/b',
      'http://gitworkshop.dev/a.com/b',
      'https://gitworkshop.dev/only',
      'https://gitworkshop.dev/not_a_name/b',
      `https://gitworkshop.dev/${npub}/bad host/repo`,
      null,
    ])
      expect(ngitAddress(u)).toBeNull()
  })
})

describe('readNgit', () => {
  const ann = sign(
    30617,
    [
      ['d', 'repo'],
      ['clone', 'https://relay.ngit.dev/x/repo.git', 'ssh://git@x/repo', 'https://relay.ngit.dev/x/repo.git'],
      ['web', 'https://gitworkshop.dev/x/repo'],
      ['relays', 'wss://relay.ngit.dev', 'ws://insecure'],
    ],
    100,
  )
  const c = (ch: string) => ch.repeat(40)
  const state = sign(
    30618,
    [
      ['d', 'repo'],
      ['refs/heads/main', c('a')],
      ['HEAD', 'ref: refs/heads/main'],
      ['refs/tags/v1', c('b')],
      ['refs/tags/v1^{}', c('c')],
      ['refs/tags/v2', c('d')],
    ],
    100,
  )
  it('reads https clone URLs, relays and the state refs, peeling annotated tags', () => {
    expect(readNgit([ann, state], pk, 'repo')).toEqual({
      clone: ['https://relay.ngit.dev/x/repo.git'],
      web: ['https://gitworkshop.dev/x/repo'],
      relays: ['wss://relay.ngit.dev'],
      tags: { v1: c('c'), v2: c('d') },
      head: c('a'),
      state: { id: state.id, created_at: 100 },
    })
  })
  it('ignores events from anyone else, another repo or with a bad signature', () => {
    const forged = { ...ann, tags: [...ann.tags, ['clone', 'https://evil.example/r.git']] }
    expect(readNgit([forged], pk, 'repo')).toBeNull()
    expect(readNgit([ann], pk, 'other')).toBeNull()
    expect(readNgit([ann], 'f'.repeat(64), 'repo')).toBeNull()
  })
})
