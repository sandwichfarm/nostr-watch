import { afterEach, describe, expect, it, vi } from 'vitest'
import { pastelPairFromString } from './pastel'

describe('pastelPairFromString', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('is deterministic and identical with or without TextEncoder', () => {
    const hosts = ['relay.damus.io', 'ünïcödé.example', '日本.example', '🦩.example', 'a']
    const withEncoder = hosts.map(pastelPairFromString)
    vi.stubGlobal('TextEncoder', undefined)
    expect(hosts.map(pastelPairFromString)).toEqual(withEncoder)
    expect(pastelPairFromString('relay.damus.io')).toEqual(withEncoder[0])
  })
})
