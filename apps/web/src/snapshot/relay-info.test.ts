import { describe, expect, it } from 'vitest'
import { nip11Problems, relayInfo } from './relay-info.ts'
import { relayInfoSchema } from './schema.ts'

const PK = 'a'.repeat(64)

describe('relayInfo (NIP-11 details for the extra columns)', () => {
  it('maps limitation keys, the cheapest fee per kind, icon, banner, retention and the operator key', () => {
    const info = {
      name: 'r',
      pubkey: PK,
      icon: 'https://r.example/i.png',
      banner: 'not a url',
      retention: [{ time: 3600 }],
      limitation: {
        max_subscriptions: 20,
        max_filters: 10,
        min_pow_difficulty: 0,
        created_at_lower_limit: -1,
        x: 1,
      },
      fees: {
        admission: [
          { amount: 5000, unit: 'sats' },
          { amount: 2100, unit: 'sats' },
        ],
        publication: [{ amount: 'free' }],
      },
    }
    const out = relayInfo(info, true, 'u4pruydqqvj8')
    expect(out).toEqual({
      nip11: true,
      errors: 1, // the banner is not a URL
      icon: true,
      retention: true,
      opValid: true,
      limits: { subs: 20, filters: 10, pow: 0 },
      fees: { admission: '2100 sats' },
      geohash: 'u4pruydqqvj8',
    })
    expect(relayInfoSchema.parse(out)).toEqual(out)
  })

  it('is honest when there is no document: only the flag and the geohash', () => {
    expect(relayInfo({}, false, null)).toEqual({ nip11: false })
    expect(relayInfo({}, false, 'u4pr')).toEqual({ nip11: false, geohash: 'u4pr' })
  })

  it('flags an invalid operator key without inventing one', () => {
    expect(relayInfo({ pubkey: 'npub1xyz' }, true, null).opValid).toBe(false)
    expect(relayInfo({ name: 'x' }, true, null).opValid).toBeUndefined()
  })

  it('counts typed-field problems only', () => {
    expect(nip11Problems({ name: 'a', supported_nips: [1, 11], limitation: {}, fees: {} })).toBe(0)
    expect(nip11Problems({ name: 3, supported_nips: ['1'], limitation: [], pubkey: 'x', fees: 'free' })).toBe(
      5,
    )
  })
})
