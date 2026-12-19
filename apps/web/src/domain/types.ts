/** Domain types shared by the snapshot, the sources and the UI. Plain data, no DOM. */

export type Network = 'clearnet' | 'tor' | 'i2p' | 'loki' | 'other'
export type Liveness = 'online' | 'stale' | 'offline' | 'unknown'
export type CheckKind = 'open' | 'read' | 'write'

/** One monitor's view of one relay at one time (a kind-30166 event, normalised). */
export interface Observation {
  relay: string
  monitor: string
  at: number
  rtt: Partial<Record<CheckKind, number>>
  network?: Network
  nips?: number[]
  software?: string
  version?: string
  geohash?: string
  countryCode?: string
  requirements?: string[]
  operator?: string
}

export interface Relay {
  url: string
  host: string
  network: Network
  liveness: Liveness
  lastSeen: number | null
  monitorsSeen: number
  monitorsTotal: number
  rtt: Partial<Record<CheckKind, number>>
  nips: number[]
  software?: string
  version?: string
  countryCode?: string
  geohash?: string
  operator?: string
  requirements: string[]
  uptime?: number
}

export interface Monitor {
  pubkey: string
  name?: string
  frequency?: number
  checks: string[]
  geohash?: string
  lastAnnounce?: number
  relays: number
}

export interface Operator {
  pubkey: string
  name?: string
  relays: string[]
}

export interface SoftwareFamily {
  slug: string
  name: string
  relays: string[]
  versions: Record<string, number>
}

// The snapshot shape (Snapshot, SnapshotRelay, …) is defined once, in src/snapshot/schema.ts
// (zod, the source of truth). domain/ stays pure and never imports snapshot/; callers that need
// both import the snapshot types from there and map into these domain types.
