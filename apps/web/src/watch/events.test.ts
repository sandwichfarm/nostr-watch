import { describe, expect, it } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'applesauce-core/helpers'
import { eventDecoder } from './events.ts'
import type { WatchSeed } from './model.ts'

const sk = generateSecretKey()
const key = getPublicKey(sk)
const owner = 'a'.repeat(64)
const nextOwner = 'b'.repeat(64)
const NOW = 1800000000
const seed: WatchSeed = {
  at: NOW - 100,
  network: {
    relays: 1,
    online: 1,
    stale: 0,
    offline: 0,
    monitors: 1,
    operators: 1,
    software: 1,
    medianOpen: 10,
  },
  monitors: [{ key, name: 'London', geo: [51, 0] }],
  operators: { [owner]: 'Operator' },
  relays: [
    {
      url: 'wss://known.example/',
      operator: owner,
      network: 'clearnet',
      geo: [48, 16],
      cc: 'AT',
      family: 'strfry',
      version: '1',
    },
  ],
  software: [],
  changes: [],
  observations: [],
}
const event = (kind: number, tags: string[][], content = '', at = NOW) =>
  finalizeEvent({ kind, tags, content, created_at: at }, sk)

describe('watch report decoding', () => {
  it('distinguishes the relay operator from the signer, and parses the report facts', () => {
    const decode = eventDecoder(seed)
    const e = event(
      30166,
      [
        ['d', 'wss://NEW.example:443/'],
        ['p', owner],
        ['rtt-open', '89'],
        ['s', 'git+https://github.com/hoytech/strfry.git'],
        ['l', '1.2.3', 'nip11.version'],
        ['l', 'USA', 'countryCode'],
        ['l', 'US', 'countryCode'],
        ['g', 'u2'],
        ['g', 'u2bz1m5'],
        ['g', 'not-valid-geohash'],
      ],
      JSON.stringify({ pubkey: nextOwner }),
    )
    expect(decode(e)).toEqual({
      kind: 'check',
      at: NOW,
      relay: {
        url: 'wss://new.example',
        operator: nextOwner,
        network: 'clearnet',
        geo: expect.any(Array),
        cc: 'US',
        family: 'strfry',
        version: '1.2.3',
      },
      monitor: seed.monitors[0],
      ms: 89,
    })
  })

  it('uses snapshot geography and operator context, but needs a reported version', () => {
    const decode = eventDecoder(seed)
    const result = decode(
      event(
        30166,
        [
          ['d', 'wss://known.example'],
          ['rtt-open', '-2'],
        ],
        '{bad json',
      ),
    )
    expect(result).toMatchObject({
      relay: { operator: owner, geo: [48, 16], cc: 'AT', family: 'strfry', version: null },
      ms: null,
    })
    expect(decode(event(30166, [['d', 'https://known.example']]))).toBeNull()
    expect(decode(event(30166, [['d', 'wss://user@known.example']]))).toBeNull()
  })

  it.each(['onion', 'i2p', 'fips'])('removes misleading geography from %s relays', (suffix) => {
    const decode = eventDecoder(seed)
    const result = decode(
      event(30166, [
        ['d', `wss://private.${suffix}`],
        ['n', 'clearnet'],
        ['g', 'u2bz1m5'],
        ['l', 'US', 'countryCode'],
      ]),
    )
    expect(result?.relay).toMatchObject({ network: suffix === 'onion' ? 'tor' : suffix, geo: null, cc: null })
  })

  it('recognises first checks (including an offline check) and normalises C updates', () => {
    const decode = eventDecoder(seed)
    const init = decode(
      event(1066, [
        ['r', 'wss://private.onion/'],
        ['O', 'init'],
        ['retry', '0'],
        ['C', 'version', '2', '3'],
      ]),
    )
    expect(init).toMatchObject({ kind: 'init', relay: { network: 'tor', geo: null, cc: null }, ms: null })
    expect(init?.changes).toBeUndefined()
    const updated = decode(
      event(1066, [
        ['r', 'wss://known.example/'],
        ['C', 'version', '1', '2'],
        ['C', 'pubkey', owner, nextOwner],
        ['C', 'nips', '[1,9]', '[1,42]'],
        ['C', 'self', 'bad', 'bad'],
        ['C', 'name', 'same', 'same'],
        ['rtt-open', '42'],
      ]),
    )
    expect(updated).toMatchObject({
      kind: 'update',
      relay: { operator: nextOwner, family: 'strfry', version: '2' },
      ms: 42,
      changes: [
        { url: 'wss://known.example', monitor: key, at: NOW, field: 'version', from: '1', to: '2' },
        { field: 'pubkey', from: owner, to: nextOwner },
        { field: 'nips', added: [42], removed: [9] },
      ],
    })
    expect(
      decode(
        event(1066, [
          ['r', 'wss://known.example'],
          ['O', 'up'],
        ]),
      ),
    ).toBeNull()
    expect(
      decode(
        event(1066, [
          ['r', 'wss://known.example'],
          ['retry', '1'],
          ['C', 'version', '2', '3'],
        ]),
      ),
    ).toBeNull()
  })

  it('uses recent reports for otherwise unknown relay metadata without rolling back on a late report', () => {
    const decode = eventDecoder(seed)
    const relay = 'wss://new.example'
    decode(
      event(
        30166,
        [
          ['d', relay],
          ['p', owner],
          ['s', 'strfry'],
          ['l', '2', 'nip11.version'],
        ],
        '',
        NOW,
      ),
    )
    decode(
      event(
        30166,
        [
          ['d', relay],
          ['p', nextOwner],
          ['s', 'old'],
        ],
        '',
        NOW - 1,
      ),
    )
    const updated = decode(
      event(
        1066,
        [
          ['r', relay],
          ['C', 'version', '2', '3'],
        ],
        '',
        NOW + 1,
      ),
    )
    expect(updated?.relay).toMatchObject({ operator: owner, family: 'strfry', version: '3' })
  })
})
