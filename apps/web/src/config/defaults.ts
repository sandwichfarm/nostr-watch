import { FRESHNESS_MULTIPLIER, type NwConfig } from './schema.ts'

/** nostr.watch monitor fleet (NIP-66 kind 10166/30166 authors). */
export const NOSTR_WATCH_MONITORS = [
  '9bbbb845e5b6c831c29789900769843ab43bb5047abe697870cb50b6fc9bf923', // amsterdam
  '9b85d54cc4bc886d60782f80d676e41bc637ed3ecc73d2bb5aabadc499d6a340', // johannesburg
  '9bb7cd94d7b688a4070205d9fb5e9cca6bd781fe7cabe780e19fdd23a036e0a1', // mumbai
  '9ba6484003e8e88600f97ebffd897b2fe82753082e8e0cd8ea19aac0ff2b712b', // newyork
  '9ba1d7892cd057f5aca5d629a5a601f64bc3e0f1fc6ed9c939845e25d5e1e254', // saopaulo
  '9bac3d58ef5a34c7c4a9b05b07c98e4afc56655542387b4d36c9d270f898592e', // seoul
  '9ba0ce3dcc28c26da0d0d87fa460c78b602a180b61eb70b62aba04505c6331f4', // siliconvalley
  '9ba046db56b8e6682c48af8d6425ffe80430a3cd0854d95381af27c5d27ca0f7', // sydney
]

/**
 * Fisherman: a multi-network monitor. Its kind 0 is named "Fisherman" and its 10166 announces frequency 86400 with
 * networks clearnet, tor, i2p and fips; it reports the tor, i2p and fips relays the fleet can't reach.
 */
export const FISHERMAN = '58faef87b34208c74ed36008eb3621a2a91f360c075c83b88e5348ea949df2d7'

/** The default monitor set: the build snapshot reads their reports, and a fresh visitor's live view starts with them. */
export const DEFAULT_MONITORS = [...NOSTR_WATCH_MONITORS, FISHERMAN]

export const DEFAULTS: NwConfig = {
  site: { url: 'https://nostr.watch', name: 'nostr.watch', snapshotCadence: '6h' },
  sources: {
    enabled: ['rest', 'cvm', 'nip66'],
    // The API and CVM judge the full list on the server. NIP-66 is the last remote source by default.
    // To put NIP-66 first, set NW_SOURCES__DEFAULT_ORDER=nip66,rest,cvm.
    defaultOrder: ['rest', 'cvm', 'nip66'],
    order: {
      'relays.live': ['nip66'],
      'relays.observations': ['nip66'],
      'relays.uptime': ['nip66'],
      'monitors.selection': ['nip66'],
    },
    userCanReorder: true,
    userCanDisable: true,
    rest: { base: 'https://api.nostr.watch/v2', timeoutMs: 8000, rps: 8 },
    cvm: {
      pubkey: '65a334b02f5913cf2c1f73376044df11254166676e7d499d0c34e2ca10cf3e16',
      relays: ['wss://relay.contextvm.org', 'wss://relay2.contextvm.org'],
      timeoutMs: 10000,
    },
    nip66: {
      relays: ['wss://relay.nostr.watch', 'wss://relaypag.es', 'wss://monitorlizard.nostr1.com'],
      indexers: ['wss://purplepag.es', 'wss://user.kindpag.es', 'wss://relay.primal.net'],
    },
  },
  monitors: { defaults: DEFAULT_MONITORS, minActive: 3, discover: true, fallback: 'rank' },
  operators: { featured: [] },
  liveness: { deadThreshold: '30d' },
  nip66: { freshnessMultiplier: FRESHNESS_MULTIPLIER.default },
  snapshot: {
    mode: 'auto',
    lastGood: true,
    strict: false,
    maxSyncRelays: 40,
    relayTimeoutMs: 120_000,
    timeoutMs: 600_000,
    concurrency: 8,
    maxRelayPages: 20000,
    relayPageWindow: '30d',
  },
  ui: {
    theme: 'system',
    skin: 'refined-graphite',
    font: 'geist',
    density: 'auto',
    motion: 'system',
    defaultView: 'table',
    defaultPreset: 'online',
    tablePageSize: 100,
  },
  features: { globe: true, map: true, audit: true, commandPalette: true, cvmInBrowser: true },
  security: { extraConnectSrc: [] },
}
