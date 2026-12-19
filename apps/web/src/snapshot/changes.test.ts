import { describe, expect, it } from 'vitest'
import { relayUrlKey } from './aggregate.ts'
import { deriveChanges, type ChangesInput } from './changes.ts'
import type { RawEvent } from './schema.ts'

const A = 'a'.repeat(64)
const B = 'b'.repeat(64)
const K1 = '1'.repeat(64)
const K2 = '2'.repeat(64)
const NOW = 1_800_000_000
const R = 'wss://relay.example'
let n = 0
/** A 1066, `h` hours before now */
const ev = (h: number, tags: string[][], pubkey = A, url = `${R}/`): RawEvent => ({
  id: (n++).toString(16).padStart(64, '0'),
  pubkey,
  created_at: NOW - h * 3600,
  kind: 1066,
  tags: [['r', url], ...tags],
  content: '',
  sig: '',
})
const run = (events: RawEvent[], over: Partial<ChangesInput> = {}) =>
  deriveChanges({
    events,
    monitors: new Set([A, B]),
    since: NOW - 86400,
    now: NOW,
    key: relayUrlKey,
    urls: new Map([[relayUrlKey(R)!, R]]),
    ...over,
  })
/** The changes without who and where */
const what = (events: RawEvent[]) => run(events).map(({ url: _u, monitor: _m, at: _a, ...c }) => c)
const doc = (sign: '+' | '-', version = '1.0.0', nips = '[1,9,11]') => [
  [`${sign}name`, 'a relay'],
  [`${sign}pubkey`, K1],
  [`${sign}supported_nips`, nips],
  [`${sign}software`, 'https://github.com/hoytech/strfry'],
  [`${sign}version`, version],
]

describe('what is a change', () => {
  it('a new value says what it is; the earlier one is unknown until an event names it', () => {
    expect(what([ev(3, [['version', '1.1']])])).toEqual([{ field: 'version', to: '1.1' }])
    expect(what([ev(3, [['version', '1.1']]), ev(2, [['version', '1.2\n']])])).toEqual([
      { field: 'version', from: '1.1', to: '1.2' },
    ])
  })
  it('single nips are added and removed, netted over the range', () => {
    expect(
      what([
        ev(5, [
          ['+supported_nips', '50'],
          ['+supported_nips', '4'],
          ['-supported_nips', '22'],
        ]),
        ev(4, [['-supported_nips', '4']]),
      ]),
    ).toEqual([{ field: 'nips', added: [50], removed: [22] }])
  })
  it('many nips in one check are nips, not a document that came back', () => {
    const nips = ['4', '12', '16', '20'].map((v) => ['+supported_nips', v])
    expect(what([ev(1, nips)])).toEqual([{ field: 'nips', added: [4, 12, 16, 20], removed: [] }])
  })
  it('owner and self keys are added, changed and removed; a value that is no key is never shown', () => {
    expect(what([ev(1, [['+self', K1]])])).toEqual([{ field: 'self', from: null, to: K1 }])
    expect(what([ev(1, [['-pubkey', K1]])])).toEqual([{ field: 'pubkey', from: K1, to: null }])
    expect(what([ev(2, [['pubkey', K1]]), ev(1, [['pubkey', K2]])])).toEqual([
      { field: 'pubkey', from: K1, to: K2 },
    ])
    expect(what([ev(2, [['pubkey', '<b>x']]), ev(1, [['+self', 'nope']])])).toEqual([])
  })
  it('rtt, dns, geo, counters and prototype names are not changes', () => {
    const tags = [
      ['rtt-open', '9'],
      ['-dns.ipv4', '1.2.3.4'],
      ['+geo.0.city', 'X'],
      ['stats.bytes.in', '5'],
      ['constructor', 'x'],
      ['+__proto__', 'x'],
    ]
    expect(what([ev(1, tags)])).toEqual([])
  })
})

describe('what is not a change', () => {
  it('a document that fails to load and comes back the same', () => {
    expect(what([ev(3, doc('-')), ev(2, doc('+'))])).toEqual([])
    expect(what([ev(3, doc('-')), ev(2, doc('+')), ev(1, doc('-'))])).toEqual([])
  })
  it('but what differs when it comes back is one', () => {
    expect(what([ev(3, doc('-')), ev(2, doc('+', '1.1.0', '[1,11,42]'))])).toEqual([
      { field: 'version', from: '1.0.0', to: '1.1.0' },
      { field: 'nips', added: [42], removed: [9] },
    ])
  })
  it('a document that comes back when its loss was not seen, and a first sight', () => {
    expect(what([ev(2, doc('+'))])).toEqual([])
    expect(what([ev(2, [['O', 'init'], ...doc('+')])])).toEqual([])
    // both leave a value to compare the next change with
    expect(what([ev(2, [['O', 'init'], ...doc('+')]), ev(1, [['version', '2']])])).toEqual([
      { field: 'version', from: '1.0.0', to: '2' },
    ])
  })
  it('a value that goes back to what it was', () => {
    expect(what([ev(3, doc('+')), ev(2, [['version', '2']]), ev(1, [['version', '1.0.0']])])).toEqual([])
    expect(what([ev(2, [['-self', K1]]), ev(1, [['+self', K1]])])).toEqual([])
  })
})

describe('which events count', () => {
  it('the range, the chosen monitors and the known relays', () => {
    const t = [['version', '2']]
    expect(
      run([ev(25, t), ev(-1, t), ev(1, t, 'c'.repeat(64)), ev(1, t, A, 'wss://other.example/')]),
    ).toEqual([])
    expect(run([ev(1, t)])).toMatchObject([{ url: R, monitor: A, at: NOW - 3600 }])
  })
  it('one change seen by two monitors is one, at the first sighting; the newest wins when they differ', () => {
    expect(run([ev(1, [['version', '2']], B), ev(2, [['version', '2']])])).toMatchObject([
      { monitor: A, at: NOW - 7200 },
    ])
    expect(run([ev(1, [['version', '3']], B), ev(2, [['version', '2']])])).toMatchObject([
      { monitor: B, to: '3' },
    ])
  })
  it("reads rstate's tags too", () => {
    expect(
      what([
        ev(1, [
          ['software.family', 'strfry'],
          ['nip11.pubkey', K1],
          ['N+', '42'],
          ['N-', '4'],
        ]),
      ]),
    ).toEqual([
      { field: 'software', to: 'strfry' },
      { field: 'pubkey', to: K1 },
      { field: 'nips', added: [42], removed: [4] },
    ])
  })
})
