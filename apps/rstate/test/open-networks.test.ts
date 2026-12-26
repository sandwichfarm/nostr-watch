/**
 * Networks are an open set: a network this service has never heard of must flow from the
 * monitor's `n` tag through aggregation, the REST API and the CVM tools without a code change.
 */
import { describe, expect, it } from 'vitest'
import Ajv from 'ajv'
import { parseRelayObservation as coreParse } from '../src/core/events/normalization.js'
import { parseRelayObservation as serviceParse } from '../src/services/normalization.js'
import { initStateCore } from '../src/core/index.js'
import type { NostrEvent } from '../src/core/types/events.js'
import { createRelaysByNetworkTool, createRelaysSearchDetailedTool } from '../src/tools/relays.js'
import { createRelaysSubscribeStateTool } from '../src/tools/subscriptions.js'
import { RestServer } from '../src/rest/server.js'
import { MetricsService } from '../src/services/metrics.js'
import { SecurityService } from '../src/services/security.js'
import { RateLimiterService } from '../src/services/rate-limiter.js'
import { DEFAULT_QUERY_SHAPE, validateNetwork } from '../src/utils/validation.js'
import { normalizeNetwork, SUGGESTED_NETWORKS } from '../src/utils/network.js'

const now = Math.floor(Date.now() / 1000)
const observation = (id: string, url: string, network: string): NostrEvent => ({
  id, pubkey: 'monitor', created_at: now, kind: 30166, sig: '', content: '{}',
  tags: [['d', url], ['n', network], ['rtt-open', '42']],
})

function seededCore() {
  const core = initStateCore({ aggregation: { quorum: 0.5 } })
  core.ingest.monitor({ pubkey: 'monitor', frequency: 600, timeout: {}, checks: ['open'], lastSeen: now, eventId: 'monitor' })
  core.ingest.observations([
    coreParse(observation('a', 'wss://relay.yggdrasil.example', 'Yggdrasil'))!,
    coreParse(observation('b', 'wss://relay.example.org', 'clearnet'))!,
    // A network named after an Object.prototype member must group like any other
    coreParse(observation('c', 'wss://relay.odd.example', 'constructor'))!,
  ])
  core.computeAll()
  return core
}

function restServer(core: ReturnType<typeof initStateCore>) {
  const security = new SecurityService(new RateLimiterService(), {
    allowedPubkeys: [], queryShape: DEFAULT_QUERY_SHAPE, enableRateLimiting: false, enableAuth: false,
  })
  return new RestServer({
    host: '127.0.0.1', port: 0, corsOrigins: '*', enableSwagger: false, allowPolicyUpdate: false,
    rateLimit: { enabled: false, requestsPerSecond: 10, maxBurst: 100 },
  }, {
    core, security, metrics: new MetricsService(), allowPolicyUpdate: false,
    getUptime: () => 0, getRelayCount: () => ({ transport: 1, ingestion: 1 }),
    getMetricsSnapshot: () => ({}), getReady: () => true,
  })
}

describe('network names are an open set', () => {
  it.each([...SUGGESTED_NETWORKS, 'yggdrasil', 'net-2.0'])('accepts %s', (network) => {
    expect(validateNetwork(network)).toBe(network)
  })

  it('normalizes case and whitespace, and rejects values that are not names', () => {
    expect(normalizeNetwork('  Yggdrasil ')).toBe('yggdrasil')
    for (const bad of ['', ' ', '__proto__', 'two words', 'a'.repeat(33), '<script>', 42, null, undefined]) {
      expect(normalizeNetwork(bad)).toBeUndefined()
    }
    expect(() => validateNetwork('two words')).toThrow()
  })

  it.each([coreParse, serviceParse])('keeps an unknown network during normalization', (parse) => {
    expect(parse(observation('a', 'wss://relay.yggdrasil.example', 'Yggdrasil'))?.network).toBe('yggdrasil')
    expect(parse(observation('a', 'wss://relay.yggdrasil.example', 'not a name'))?.network).toBeUndefined()
  })

  it('aggregates, groups and filters an unknown network', () => {
    const core = seededCore()
    expect(core.query.relays.getState('wss://relay.yggdrasil.example')?.network?.value).toBe('yggdrasil')
    const grouped = core.query.relays.byNetwork()
    expect(grouped.yggdrasil).toHaveLength(1)
    expect(grouped.clearnet).toHaveLength(1)
    expect(grouped.constructor).toEqual([expect.stringContaining('relay.odd.example')])
    expect(core.query.relays.search({ network: 'yggdrasil' })).toHaveLength(1)
    expect(core.query.relays.search({ network: 'YGGDRASIL' })).toHaveLength(1)
    expect(core.query.relays.search({ network: 'nowhere' })).toHaveLength(0)
  })

  it('accepts an unknown network in every CVM input schema and returns it in output', async () => {
    const core = seededCore()
    const ajv = new Ajv({ strict: false })
    const search = createRelaysSearchDetailedTool({ core })
    const groups = createRelaysByNetworkTool({ core })
    const subscribe = createRelaysSubscribeStateTool({} as any)
    expect(ajv.compile(search.inputSchema)({ network: 'yggdrasil' })).toBe(true)
    expect(ajv.compile(subscribe.inputSchema)({ network: 'yggdrasil' })).toBe(true)
    expect(JSON.stringify([search.inputSchema, subscribe.inputSchema, groups.outputSchema])).not.toContain('"enum":["clearnet"')

    const grouped = await groups.handler({})
    expect(ajv.compile(groups.outputSchema!)(grouped)).toBe(true)
    expect(grouped.groups.find((group: any) => group.network === 'yggdrasil')?.count).toBe(1)

    const found = await search.handler({ network: 'yggdrasil' } as any)
    expect(found.relays).toHaveLength(1)
    expect((found.relays[0] as any).network.value).toBe('yggdrasil')
  })

  it('serves an unknown network over REST', async () => {
    const core = seededCore()
    const rest = restServer(core)
    try {
      const app = rest.getApp()
      const byNetwork = await app.inject({ method: 'GET', url: '/relays/by/network' })
      expect(byNetwork.statusCode).toBe(200)
      const groups = byNetwork.json().groups
      expect(groups.find((group: any) => group.network === 'yggdrasil')?.count).toBe(1)
      expect(groups.find((group: any) => group.network === 'constructor')?.count).toBe(1)

      for (const url of ['/relays/search', '/relays/search/detailed']) {
        const response = await app.inject({ method: 'POST', url, payload: { network: 'yggdrasil' } })
        expect(response.statusCode).toBe(200)
        expect(response.json().relays).toHaveLength(1)
      }

      const online = await app.inject({ method: 'POST', url: '/relays/online', payload: { network: 'yggdrasil' } })
      expect(online.statusCode).toBe(200)
      expect(online.json().relays).toEqual([expect.stringContaining('relay.yggdrasil.example')])
    } finally {
      await rest.getApp().close()
    }
  })
})
