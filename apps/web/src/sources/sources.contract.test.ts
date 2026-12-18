import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Filter, NostrEvent } from 'applesauce-core/helpers'
import { parseSnapshot } from '../snapshot/schema.ts'
import { relayKey, validPatch, type DataSource, type RelayPatch } from './contract.ts'
import { contractTarget, targetEndpoints } from './contract-target.ts'
import { cvmSource, toolPayload, type CallTool } from './cvm.ts'
import { nip66Source } from './nip66.ts'
import { restSource } from './rest.ts'
import { snapshotSource } from './snapshot.ts'

const FX = join(import.meta.dirname, '..', '..', 'fixtures')
const json = (p: string) => JSON.parse(readFileSync(join(FX, p), 'utf8'))
const target = contractTarget(process.env)
const live = targetEndpoints(target, process.env)

const sample = json('nip66.sample.json') as { recordedAt: number; events: NostrEvent[] }
const now = Math.max(...sample.events.map((e) => e.created_at)) + 60

/** A minimal NIP-01 matcher, enough for the filters the adapter builds. */
const matches = (e: NostrEvent, f: Filter) =>
  (!f.kinds || f.kinds.includes(e.kind)) &&
  (!f.authors || f.authors.includes(e.pubkey)) &&
  (!f.since || e.created_at >= f.since) &&
  (!f['#d'] || e.tags.some((t) => t[0] === 'd' && f['#d']!.includes(t[1]!)))

function fixtureFetch(routes: Record<string, unknown>): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const u = new URL(String(input))
    const key = Object.keys(routes).find((k) => u.pathname.endsWith(k))
    if (!key) return new Response('not found', { status: 404 })
    if (u.pathname.endsWith('/relays/detailed') && Number(u.searchParams.get('offset')) > 0)
      return Response.json({ relays: [] })
    return Response.json(routes[key])
  }) as typeof fetch
}

// the recorded page is the whole list here; the server's availability lists are derived from its rows
const recorded = json('rest/relays-detailed.json') as { relays: { relayUrl: string }[] }
const listed = recorded.relays.map((r) => r.relayUrl)
const lists = {
  online: { relays: listed.slice(0, -1), total: listed.length - 1 },
  offline: { relays: listed.slice(-1), total: 1 },
}
const restRoutes = {
  '/relays/detailed': { ...recorded, total: listed.length },
  '/relays/online': lists.online,
  '/relays/offline': lists.offline,
  '/relays/state': json('rest/relay-state.json'),
  '/monitors': json('rest/monitors.json'),
}
const cvmTools: Record<string, unknown> = {
  'relays/online': { structuredContent: lists.online },
  'relays/offline': { structuredContent: lists.offline },
  'relays/state': json('cvm/relays-state.json'),
  'monitors/list': json('cvm/monitors-list.json'),
}
const cvmFixtureCall: CallTool = async (name) => {
  if (!(name in cvmTools)) throw new Error(`unknown tool ${name}`)
  return cvmTools[name]
}

function sources(): DataSource[] {
  const snap = parseSnapshot(json('snapshot.fixture.json'))
  return [
    snapshotSource(snap),
    nip66Source({
      request: async (filters) => sample.events.filter((e) => filters.some((f) => matches(e, f))),
      monitors: () => [],
      windowSec: 7 * 86400,
      now: () => now,
    }),
    restSource({
      base: live?.rest ?? 'http://fixtures.invalid',
      timeoutMs: 5000,
      rps: 1000,
      fetch: live ? fetch : fixtureFetch(restRoutes),
      pageSize: 25,
    }),
    cvmSource({ callTool: cvmFixtureCall, timeoutMs: 5000 }),
  ]
}

function assertShape(p: RelayPatch) {
  expect(validPatch(p)).toBe(true)
  expect(p.url).toBe(relayKey(p.url))
  if (p.rtt)
    for (const v of Object.values(p.rtt)) expect(v === null || (typeof v === 'number' && v >= 0)).toBe(true)
  if (p.state) expect(['online', 'stale', 'offline']).toContain(p.state)
  if (p.software?.family !== undefined)
    expect(p.software.family === null || /^[a-z0-9._-]+$/i.test(p.software.family)).toBe(true)
}

describe(`shared source contract (target: ${target})`, () => {
  for (const s of sources()) {
    describe(s.id, () => {
      it('lists relays in the shared domain shape', async () => {
        const relays = await s.listRelays!()
        expect(relays.length).toBeGreaterThan(0)
        relays.forEach(assertShape)
      })
      it('returns one relay state or null', async () => {
        const [first] = await s.listRelays!()
        const st = await s.relayState!(first!.url)
        if (st) {
          assertShape(st)
          expect(st.url).toBe(first!.url)
        }
        if (s.id === 'snapshot' || s.id === 'nip66')
          expect(await s.relayState!('wss://never.invalid/')).toBeNull()
      })
      it('lists monitors with hex pubkeys', async () => {
        for (const m of await s.listMonitors!()) expect(m.pubkey).toMatch(/^[0-9a-f]{64}$/)
      })
    })
  }
})

describe('contract target switch (M5.11)', () => {
  it('defaults to fixtures and validates values', () => {
    expect(contractTarget({})).toBe('fixtures')
    expect(contractTarget({ NW_CONTRACT_TARGET: 'LOCAL' })).toBe('local')
    expect(() => contractTarget({ NW_CONTRACT_TARGET: 'staging' })).toThrow(/fixtures\|local\|production/)
  })
  it('resolves endpoints per target', () => {
    expect(targetEndpoints('fixtures', {})).toBeNull()
    expect(targetEndpoints('local', {})?.rest).toBe('http://127.0.0.1:3000')
    expect(targetEndpoints('production', {})?.rest).toMatch(/^https:\/\//)
    expect(
      targetEndpoints('local', {
        NW_SOURCES__CVM__RELAYS: 'ws://a,ws://b',
        NW_SOURCES__REST__BASE: 'http://x',
      }),
    ).toMatchObject({
      rest: 'http://x',
      cvmRelays: ['ws://a', 'ws://b'],
    })
  })
})

describe('CVM tool payloads', () => {
  it('reads structured content, text JSON, and maps errors', () => {
    expect(toolPayload({ structuredContent: { a: 1 } })).toEqual({ a: 1 })
    expect(toolPayload({ content: [{ type: 'text', text: '{"b":2}' }] })).toEqual({ b: 2 })
    expect(() =>
      toolPayload({ isError: true, content: [{ type: 'text', text: 'Payment required' }] }),
    ).toThrow(/Payment/)
    expect(() => toolPayload({ isError: true })).toThrow(/tool error/)
    expect(() => toolPayload({ content: [] })).toThrow(/empty/)
    expect(() => toolPayload({ content: [{ type: 'text', text: 'nope' }] })).toThrow(/invalid JSON/)
  })
})
