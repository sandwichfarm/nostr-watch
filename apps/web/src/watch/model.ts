import type { RelayChange } from '../snapshot/changes.ts'
import type { Snapshot } from '../snapshot/schema.ts'
import { networkOf } from '../domain/relay-network.ts'

export type Geo = [number, number] // latitude, longitude
export interface Station {
  key: string
  name: string
  geo: Geo | null
}

export interface WatchRelay {
  url: string
  operator: string | null
  network: string
  geo: Geo | null
  cc: string | null
  family: string | null
  version: string | null
}

export interface WatchSeed {
  at: number
  network: Omit<Snapshot['network'], 'trends'>
  monitors: Station[]
  operators: Record<string, string>
  /** Public Lightning address claims from the monitor and operator profiles. */
  lud16?: Record<string, string>
  relays: WatchRelay[]
  software: Snapshot['software']
  changes: RelayChange[]
  // Indices into relays and monitors for recorded reports, used for replay, never counted as new.
  observations: [relay: number, monitor: number, at: number, ms: number | null][]
}
export interface WatchEvent {
  kind: 'check' | 'init' | 'update'
  at: number
  relay: WatchRelay
  monitor: Station
  ms: number | null
  changes?: RelayChange[]
}
export type FeedStatus = 'connecting' | 'live' | 'offline' | 'disabled'

/** These networks have no meaningful surface location, even when a report includes one. */
export function placeRelay(relay: WatchRelay): WatchRelay {
  const scheme = networkOf(relay.url)
  const network = scheme === 'clearnet' ? relay.network.toLowerCase() : scheme
  const p = relay.geo
  if (
    ['tor', 'i2p', 'fips'].includes(network) ||
    !p ||
    !p.every(Number.isFinite) ||
    Math.abs(p[0]) > 90 ||
    Math.abs(p[1]) > 180
  ) {
    return { ...relay, network, geo: null, cc: null }
  }
  return { ...relay, network }
}
