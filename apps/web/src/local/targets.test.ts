import { describe, expect, it } from 'vitest'
import { listTargets, probeTarget, probeTargets } from './targets.ts'
import { snapshotCandidates } from './monitor.ts'
import { toRow } from '../table/row.ts'

const root = 'wss://relay.example'
const item = (path = '', fingerprint?: string | null) => ({ url: root + path, fingerprint })

describe('the browser relay directory', () => {
  it.each([
    null,
    '',
    'ws://relay.example',
    'https://relay.example',
    'wss://relay',
    'wss://user@relay.example',
    'wss://10.0.0.1',
    'wss://[::ffff:7f00:1]',
    'wss://0x7f000001',
    'wss://192.168.2.1:443',
    'wss://router.local',
    'wss://host.internal',
    'wss://host.onion',
    'wss://host.i2p',
    'wss://127.1',
    'wss://relay.example/?secret=x',
    'wss://relay.example:0',
    'wss://relay.example:65536',
    'wss://relay.example/..',
    'wss://relay.example/#secret',
    'wss://localhost',
  ])('rejects unsupported or private destinations (%s)', (url) => expect(probeTarget(url)).toBeNull())

  it('prioritizes the account, normalizes URLs and honors blocks without collapsing different ports', () => {
    expect(
      probeTargets(
        [
          item('/notes'),
          { url: 'WSS://RELAY.EXAMPLE:443/' },
          item(),
          item(':8443'),
          item('/blocked'),
          item('/notes/'),
          { url: 'ws://private.example' },
        ],
        new Set([root + '/blocked']),
      ),
    ).toEqual([root + '/notes', root, root + ':8443'])
  })

  it('keeps independently deployed paths and overrides, using the shallowest representative', () => {
    const lang = 'wss://lang.relays.land'
    expect(
      probeTargets([
        item('/deep/nest', 'a'),
        item('/inbox', 'a'),
        item('/outbox', 'a'),
        item('/other', 'b'),
        item('/alias', 'b'),
        item('/unknown'),
        item('/absent', null),
        item('', 'a'),
        item('/relay.example'),
        item('/' + 'A'.repeat(64)),
        item('/npub1' + 'k'.repeat(58)),
        { url: lang, fingerprint: 'x' },
        { url: lang + '/de', fingerprint: 'x' },
      ]),
    ).toEqual([
      root + '/inbox',
      root + '/outbox',
      root + '/alias',
      root + '/unknown',
      root,
      lang,
      lang + '/de',
    ])
    expect(probeTargets([item('/long', null), item('/a', null), item('/real', 'c')])).toEqual([
      root + '/a',
      root + '/real',
    ])
  })

  it('ignores volatile fields and weak metadata when comparing NIP-11 snapshots', () => {
    const row = toRow({
      url: root,
      name: 'Garden',
      description: 'Community relay',
      nips: [12, 1],
      info: { nip11: true, limits: { subs: 2, filters: 3 }, geohash: 'ww' },
    })!
    const candidates = snapshotCandidates([
      row,
      {
        ...row,
        url: root + '/alias',
        nips: [1, 12],
        info: { nip11: true, limits: { filters: 3, subs: 2 }, geohash: 'us' },
      },
      { ...row, url: root + '/other', name: 'Other' },
      { ...row, name: null, url: root + '/uncertain' },
    ])
    expect(probeTargets(candidates)).toEqual([root, root + '/other', root + '/uncertain'])
  })
})

it('checks listed addresses as they are, without blocked, unreachable or repeated ones', () => {
  const lists = new Map([
    ['a', ['wss://one.example', 'wss://one.example/team', 'wss://blocked.example', 'ws://plain.example']],
    ['b', ['wss://one.example/', 'wss://two.example']],
    ['c', ['wss://never.example']],
  ])
  expect([...listTargets(lists, ['a', 'b', 'gone'], new Set(['wss://blocked.example']))]).toEqual([
    'wss://one.example',
    'wss://one.example/team',
    'wss://two.example',
  ])
})
