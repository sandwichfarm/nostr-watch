import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nprofileEncode, npubEncode, nsecEncode } from 'applesauce-core/helpers/pointers'
import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  verifyEvent,
  type NostrEvent,
} from 'applesauce-core/helpers'
import { createMockNapEnvironment } from '@kehto/mocks'
import {
  createProfileLookup,
  profileData,
  profileRelays,
  profileTarget,
  shellConnectSrc,
  type ProfileLookupOptions,
} from './common.ts'

const key = generateSecretKey()
const pk = getPublicKey(key)
const kind0 = (content: unknown, created_at = 100, sk = key, kind = 0): NostrEvent =>
  finalizeEvent({ kind, created_at, tags: [], content: JSON.stringify(content) }, sk)
const A = 'wss://a.example'
const B = 'wss://b.example'
type Req = ProfileLookupOptions['req']
/** relays that answer at once with these events */
const relays = (by: Record<string, NostrEvent[]>) =>
  vi.fn<Req>(async (relay) => ({ events: by[relay] ?? [], eose: true }))
const lookup = (req: Req, more: Partial<ProfileLookupOptions> = {}) =>
  createProfileLookup({ relays: [A, B], req, verify: verifyEvent, ...more })

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe('profileTarget', () => {
  it('takes a hex pubkey, an npub or an nprofile', () => {
    expect(profileTarget(pk)).toBe(pk)
    expect(profileTarget(npubEncode(pk))).toBe(pk)
    expect(profileTarget(nprofileEncode({ pubkey: pk, relays: ['wss://evil.example'] }))).toBe(pk)
  })
  it('refuses everything else, secret keys included', () => {
    for (const bad of [
      nsecEncode(key),
      pk.toUpperCase(),
      'npub1nope',
      '',
      null,
      7,
      `nprofile1${'q'.repeat(6000)}`,
    ])
      expect(profileTarget(bad)).toBeNull()
  })
})

describe('profileData', () => {
  it('names display_name displayName, keeps extra fields and drops named fields that are not text', () => {
    expect(profileData('{"name":"a","display_name":"b","picture":4,"bot":true}')).toEqual({
      name: 'a',
      displayName: 'b',
      bot: true,
    })
  })
  it('is null for content that is not an object', () => {
    for (const bad of ['', 'x', '[]', 'null', '3']) expect(profileData(bad)).toBeNull()
  })
})

describe('common.getProfile', () => {
  it('returns the newest kind 0 of all relays, raw, with the relays it was seen on', async () => {
    const old = kind0({ name: 'old' }, 100)
    const now = kind0({ name: 'new' }, 200)
    const r = await lookup(relays({ [A]: [old, now], [B]: [now] }))(npubEncode(pk))
    expect(r).toEqual({
      ok: true,
      pubkey: pk,
      profile: { name: 'new' },
      result: { event: now, sidecar: { relayHints: [A, B] } },
    })
  })
  it('ignores forged events, other kinds and authors nobody asked for', async () => {
    const forged = { ...JSON.parse(JSON.stringify(kind0({ name: 'x' }))), content: '{"name":"forged"}' }
    const req = relays({
      [A]: [forged, kind0({ name: 'y' }, 1, key, 1), kind0({ name: 'z' }, 1, generateSecretKey())],
    })
    expect(await lookup(req)(pk)).toEqual({ ok: true, pubkey: pk, profile: null })
  })
  it('checks an event once however many relays hold it, and never lets a changed copy ride on that check', async () => {
    const event = JSON.parse(JSON.stringify(kind0({ name: 'real' }))) as NostrEvent
    const verify = vi.fn((e: NostrEvent) => verifyEvent(JSON.parse(JSON.stringify(e)) as NostrEvent))
    const r = await lookup(
      relays({ [A]: [event], [B]: [{ ...event }, { ...event, content: '{"name":"forged"}' }] }),
      {
        verify,
      },
    )(pk)
    expect(r.result).toEqual({ event, sidecar: { relayHints: [A, B] } })
    expect(verify).toHaveBeenCalledTimes(1)
  })
  it('checks only the profiles that are asked for, not all that arrive', async () => {
    const other = generateSecretKey()
    const req = relays({ [A]: [kind0({ name: 'a' }), kind0({ name: 'b' }, 1, other)] })
    const verify = vi.fn(verifyEvent)
    const get = lookup(req, { verify, alongside: () => [getPublicKey(other)] })
    expect((await get(pk)).profile).toEqual({ name: 'a' })
    expect(verify).toHaveBeenCalledTimes(1)
    expect((await get(getPublicKey(other))).profile).toEqual({ name: 'b' })
    expect(verify).toHaveBeenCalledTimes(2)
  })
  it('passes over a newer forged event for the newest real one', async () => {
    const real = kind0({ name: 'real' }, 100)
    const forged = { ...JSON.parse(JSON.stringify(real)), created_at: 900, content: '{"name":"forged"}' }
    expect((await lookup(relays({ [A]: [forged], [B]: [real] }))(pk)).profile).toEqual({ name: 'real' })
    // the same id, signature and content with another date, seen first
    const redated = { ...JSON.parse(JSON.stringify(real)), created_at: 900 }
    expect((await lookup(relays({ [A]: [redated], [B]: [real] }))(pk)).result).toEqual({
      event: real,
      sidecar: { relayHints: [B] },
    })
  })
  it('refuses an invalid target without asking a relay', async () => {
    const req = relays({})
    expect(await lookup(req)('nsec1x')).toEqual({ ok: false, pubkey: '', error: 'invalid-profile-target' })
    expect(req).not.toHaveBeenCalled()
  })
  it('never contacts the relays an nprofile names', async () => {
    const req = relays({})
    await lookup(req)(nprofileEncode({ pubkey: pk, relays: ['wss://evil.example'] }))
    expect(req.mock.calls.map((c) => c[0])).toEqual([A, B])
  })
  it('asks for the other monitors in the same request, once', async () => {
    const other = generateSecretKey()
    const opk = getPublicKey(other)
    const req = relays({ [A]: [kind0({ name: 'a' }), kind0({ name: 'b' }, 1, other)] })
    const get = lookup(req, { alongside: () => [opk, pk, 'junk'] })
    const [a, b] = await Promise.all([get(pk), get(opk)])
    expect([a.profile?.name, b.profile?.name]).toEqual(['a', 'b'])
    expect(req).toHaveBeenCalledTimes(2) // one per relay
    expect(req.mock.calls[0]![1]).toEqual({ kinds: [0], authors: [pk, opk] })
  })
  it('does not wait out a hung relay once a profile is found', async () => {
    const req: Req = (relay) =>
      relay === A ? Promise.resolve({ events: [kind0({ name: 'a' })], eose: true }) : new Promise(() => {})
    const p = lookup(req, { graceMs: 600, timeoutMs: 4500 })(pk)
    await vi.advanceTimersByTimeAsync(600)
    expect((await p).profile).toEqual({ name: 'a' })
  })
  it('answers relay-timeout when no relay does, and tries again next time', async () => {
    let up = false
    const req: Req = async () => {
      if (!up) throw new Error('down')
      return { events: [kind0({ name: 'a' })], eose: true }
    }
    const get = lookup(req)
    expect(await get(pk)).toMatchObject({ ok: false, pubkey: pk, error: 'relay-timeout' })
    up = true
    expect(await get(pk)).toMatchObject({ ok: true, profile: { name: 'a' } })
  })
  it('gives up in time for the napplet, which waits 6 s', async () => {
    const p = lookup(() => new Promise(() => {}))(pk)
    await vi.advanceTimersByTimeAsync(5000)
    expect(await p).toMatchObject({ ok: false, error: 'relay-timeout' })
  })
  it('uses the kind 0 it holds when relays are off, or have nothing newer', async () => {
    const held = kind0({ name: 'held' }, 300)
    const known = () => held
    const off = await lookup(relays({}), { relays: [], known })(pk)
    expect(off).toEqual({ ok: true, pubkey: pk, profile: { name: 'held' }, result: { event: held } })
    expect((await lookup(relays({ [A]: [kind0({ name: 'old' })] }), { known })(pk)).profile).toEqual({
      name: 'held',
    })
  })
})

// What host.ts leaves to the signed-out service, held to NAP-COMMON @ 8cd0eae.
describe('the rest of NAP-COMMON without a signed-in user', () => {
  const service = createMockNapEnvironment({ seed: 7, user: '', only: ['common'] }).services.common!
  const call = (message: Record<string, unknown>) => {
    let out: Record<string, unknown> | undefined
    service.handleMessage('w', { id: '1', ...message } as never, (m) => (out = m as never))
    return out
  }
  it('encodes and decodes public identifiers', () => {
    const value = npubEncode(pk)
    expect(call({ type: 'common.encodeNip19', input: { type: 'npub', hex: pk } })).toMatchObject({
      ok: true,
      value,
    })
    expect(call({ type: 'common.decodeNip19', value })).toMatchObject({
      ok: true,
      nip19Type: 'npub',
      hex: pk,
    })
  })
  it('refuses nsec and oversized strings', () => {
    const decode = (value: string) => call({ type: 'common.decodeNip19', value })
    expect(decode(nsecEncode(key))).toMatchObject({ ok: false, error: 'unsupported-nip19-type' })
    expect(decode(`npub1${'q'.repeat(5001)}`)).toMatchObject({ ok: false })
    expect(call({ type: 'common.encodeNip19', input: { type: 'nsec', hex: pk } })).toMatchObject({
      ok: false,
    })
  })
  it('answers not-signed-in to follows and to every action', () => {
    const npub = npubEncode(pk)
    for (const m of [
      { type: 'common.follows' },
      { type: 'common.follow', pubkeys: [npub] },
      { type: 'common.unfollow', pubkeys: [npub] },
      { type: 'common.react', targetEventId: pk, reaction: '+' },
      { type: 'common.report', target: { type: 'pubkey', pubkey: npub }, reason: 'spam', text: '' },
    ])
      expect(call(m), m.type).toMatchObject({
        type: `${m.type}.result`,
        id: '1',
        ok: false,
        error: 'not-signed-in',
      })
  })
})

describe('the shell document', () => {
  it('reads its relays from the page and lists exactly their origins', () => {
    const list = profileRelays(`${A}, ${B}/path,${A},https://x.example,junk`)
    expect(list).toEqual([A, `${B}/path`])
    expect(profileRelays(undefined)).toEqual([])
    expect(shellConnectSrc(list)).toBe(`connect-src 'self' ${A} ${B}`)
  })
})
