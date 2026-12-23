import { describe, expect, it } from 'vitest'
import { lightningAddress } from './lightning-address.ts'

describe('Lightning profile addresses', () => {
  it('retains the payment name and normalizes the public domain', () => {
    expect(lightningAddress('  Wallet+tips@PAY.Example ')).toBe('Wallet+tips@pay.example')
  })

  it('rejects invalid names, local destinations and URL components', () => {
    for (const raw of [
      null,
      2,
      '',
      'not-an-address',
      'a@@pay.example',
      'a@-pay.example',
      'a@local',
      'a@127.0.0.1',
      'a@wallet.local',
      'a@pay.example/path',
      'a@pay.example:8443',
      '..@pay.example',
      'a?b@pay.example',
      'a/b@pay.example',
      'a'.repeat(65) + '@pay.example',
      'a@' + 'a'.repeat(64) + '.example',
    ])
      expect(lightningAddress(raw)).toBeNull()
  })
})
