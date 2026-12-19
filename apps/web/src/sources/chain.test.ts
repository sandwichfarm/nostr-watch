// Per-capability source chains (architecture/failover.md): every failure mode falls through to the next source in
// order, nothing is paid for, and the slots a backend does not offer are named without being probed.
import { describe, expect, it, vi } from 'vitest'
import {
  SourceError,
  type DataSource,
  type RelayHistory,
  type RelayPatch,
  type SourceId,
} from './contract.ts'
import { CAPABILITIES } from './matrix.ts'
import { SourceRouter } from './router.ts'
import { restSource } from './rest.ts'
import { cvmSource } from './cvm.ts'
import { nip66History, type Nip66Io } from './nip66.ts'
import type { NostrEvent } from 'applesauce-core/helpers'

const patch: RelayPatch = { url: 'wss://r.example/', state: 'online' }
const fake = (id: SourceId, over: Partial<DataSource>): DataSource => ({
  id,
  capabilities: new Set(CAPABILITIES[id]),
  ...over,
})
const ok = (id: SourceId, list: RelayPatch[] = [patch]) => fake(id, { listRelays: vi.fn(async () => list) })
const router = (sources: DataSource[], order: SourceId[] = ['rest', 'cvm', 'nip66']) =>
  new SourceRouter({ sources, enabled: ['rest', 'cvm', 'nip66'], order })
const res = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const rest = (f: typeof fetch) =>
  restSource({ base: 'https://api.test/v2', timeoutMs: 200, rps: 1000, fetch: f })

describe('current-state chain (relays.list): api → cvm → nip-66 → snapshot', () => {
  const modes: [string, typeof fetch, RegExp][] = [
    ['402 payment required', async () => res(402), /payment required/],
    ['404', async () => res(404), /HTTP 404/],
    [
      'timeout',
      (_u, init) =>
        new Promise((_, rej) => init!.signal!.addEventListener('abort', () => rej(new Error('aborted')))),
      /aborted/,
    ],
    ['network error', async () => Promise.reject(new TypeError('Failed to fetch')), /Failed to fetch/],
    ['schema mismatch', async () => res(200, { relays: [{ relayUrl: 'not a url' }] }), /empty relay list/],
    ['empty list', async () => res(200, { relays: [] }), /empty relay list/],
    ['not JSON', async () => new Response('<html>', { status: 200 }), /invalid JSON/],
  ]
  for (const [name, f, why] of modes)
    it(`api ${name} → falls through to nip-66`, async () => {
      const cvm = fake('cvm', {
        listRelays: vi.fn(async () => Promise.reject(new SourceError('cvm: no transport', 'unavailable'))),
      })
      const nip = ok('nip66')
      const r = await router([rest(f), cvm, nip]).listRelays()
      expect(r.source).toBe('nip66')
      expect(r.value).toEqual([patch])
      expect(r.skipped.map((s) => s.source)).toEqual(['rest', 'cvm'])
      expect(r.skipped[0]!.reason).toMatch(why)
    })

  it('a 402 never pays: one plain GET, no payment headers, and the breaker holds the api off', async () => {
    const f = vi.fn(async () => res(402, { invoice: 'lnbc…' }))
    const rt = router([rest(f as unknown as typeof fetch), ok('nip66')])
    await rt.listRelays()
    await rt.listRelays()
    expect(f).toHaveBeenCalledTimes(1)
    const init = (f.mock.calls[0] as unknown as [string, RequestInit])[1]
    expect(JSON.stringify(init.headers)).not.toMatch(/authorization|l402|cashu|x-payment/i)
    expect(rt.breaker('rest', 'relays.list').state).toBe('open')
  })

  it('a cvm tool error that asks for payment is a payment failure, and falls through', async () => {
    const cvm = cvmSource({
      callTool: async () => ({ isError: true, content: [{ type: 'text', text: '402 payment required' }] }),
      timeoutMs: 100,
    })
    const r = await router([cvm, ok('nip66')], ['cvm', 'nip66']).listRelays()
    expect(r.source).toBe('nip66')
    expect(r.skipped[0]).toMatchObject({ source: 'cvm', reason: expect.stringMatching(/payment/) })
  })

  it('the api answering wins, and nip-66 is not asked', async () => {
    const nip = ok('nip66')
    const r = await router([ok('rest'), nip]).listRelays()
    expect(r.source).toBe('rest')
    expect(nip.listRelays).not.toHaveBeenCalled()
  })

  it('an empty nip-66 delta is a valid answer (nothing changed since the snapshot)', async () => {
    const r = await router([ok('nip66', [])], ['nip66']).listRelays()
    expect(r).toMatchObject({ source: 'nip66', value: [] })
  })

  it('an answer that is not a list is invalid and counts against the source', async () => {
    const bad = fake('rest', { listRelays: vi.fn(async () => ({ nope: 1 }) as unknown as RelayPatch[]) })
    const rt = router([bad, ok('nip66')])
    const r = await rt.listRelays()
    expect(r.skipped[0]).toMatchObject({ source: 'rest', reason: 'rest: not a list' })
    expect(rt.health.get()['rest:relays.list']?.reason).toBe('rest: not a list')
  })

  it('every source down → NoSourceAvailable listing why (the page keeps its snapshot)', async () => {
    const down = (id: SourceId) =>
      fake(id, {
        listRelays: vi.fn(async () => Promise.reject(new SourceError(`${id}: down`, 'unavailable'))),
      })
    await expect(router([down('rest'), down('cvm'), down('nip66')]).listRelays()).rejects.toThrow(
      /rest \(rest: down\), cvm \(cvm: down\), nip66 \(nip66: down\)/,
    )
  })
})

describe('history chain (relay.history): api, cvm (not offered) → rstate events → raw 1066 → empty', () => {
  const h: RelayHistory = {
    url: patch.url,
    via: 'nip66-1066',
    monitors: 1,
    uptime30d: 99,
    uptimeDays: null,
    rttSeries: [],
  }
  it('names the api and cvm slots without probing them, then asks nip-66', async () => {
    const restH = vi.fn()
    const nip = fake('nip66', { relayHistory: vi.fn(async () => h) })
    const r = await router([fake('rest', { relayHistory: restH }), fake('cvm', {}), nip]).relayHistory(
      patch.url,
    )
    expect(r.source).toBe('nip66')
    expect(r.value).toBe(h)
    expect(r.skipped).toEqual([
      { source: 'rest', reason: 'not offered by rstate' },
      { source: 'cvm', reason: 'not offered by rstate' },
    ])
    expect(restH).not.toHaveBeenCalled()
  })
  it('no history from nip-66 falls to the snapshot, then to an honest empty answer', async () => {
    const none = fake('nip66', { relayHistory: vi.fn(async () => null) })
    const snap = fake('snapshot', { relayHistory: vi.fn(async () => h) })
    const rt = new SourceRouter({ sources: [none, snap], enabled: ['nip66'], order: ['nip66'] })
    expect((await rt.relayHistory(patch.url)).source).toBe('snapshot')
    const empty = new SourceRouter({ sources: [none], enabled: ['nip66'], order: ['nip66'] })
    await expect(empty.relayHistory(patch.url)).rejects.toThrow(/no history for this relay/)
  })
})

describe('nip66History', () => {
  const M = 'a'.repeat(64)
  const NOW = 1_700_000_000
  const ev = (kind: number, at: number, tags: string[][], pubkey = M): NostrEvent =>
    ({ id: `${kind}${at}`, pubkey, created_at: at, kind, tags, content: '', sig: '' }) as NostrEvent
  const io = (events: NostrEvent[]): Nip66Io & { asked: unknown[] } => {
    const asked: unknown[] = []
    return {
      asked,
      request: async (f) => (asked.push(f), events),
      monitors: () => [M],
      windowSec: 0,
    }
  }
  it('derives uptime and rtt from raw 1066 judged on the monitor frequency', async () => {
    const d = ['d', 'wss://r.example/']
    const events = [
      ev(10166, NOW - 40 * 86400, [['frequency', '3600']]),
      ev(30166, NOW - 600, [d]),
      ...Array.from({ length: 24 }, (_, i) =>
        ev(1066, NOW - (24 - i) * 3600 + 60, [
          ['r', 'wss://r.example/'],
          ['rtt-open', String(100 + i)],
        ]),
      ),
    ]
    const x = io(events)
    const r = await nip66History(x, 'wss://R.example', NOW)
    expect(r).toMatchObject({ url: 'wss://r.example/', via: 'nip66-1066', monitors: 1 })
    expect(r!.uptime30d).toBeGreaterThan(0)
    expect(r!.rttSeries[0]!.points.filter((p) => p != null).length).toBeGreaterThan(1)
    expect(JSON.stringify(x.asked)).toContain(`"since":${NOW - 30 * 86400}`)
  })
  it('no history events → null (the chain moves on)', async () => {
    expect(
      await nip66History(io([ev(10166, NOW, [['frequency', '3600']])]), 'wss://r.example/', NOW),
    ).toBeNull()
  })
})
