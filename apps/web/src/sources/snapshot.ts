import type { Snapshot, SnapshotRelay } from '../snapshot/schema.ts'
import { relayKey, type DataSource, type MonitorInfo, type RelayPatch } from './contract.ts'
import { CAPABILITIES } from './matrix.ts'

export const patchFromSnapshot = (r: SnapshotRelay): RelayPatch => ({
  url: relayKey(r.url),
  network: r.network,
  nips: r.nips,
  rtt: r.rtt,
  lastSeen: r.lastSeen,
  seenBy: r.seenBy,
  state: r.state,
  requirements: r.requirements,
  cc: r.cc,
  software: { family: r.software.family, version: r.software.version },
})

/** The build-time baseline as a source: always available, never stale-checked. */
export function snapshotSource(snap: Snapshot): DataSource {
  const byUrl = new Map(snap.relays.map((r) => [relayKey(r.url), r]))
  return {
    id: 'snapshot',
    capabilities: new Set(CAPABILITIES.snapshot),
    listRelays: async () => snap.relays.map(patchFromSnapshot),
    relayState: async (url) => {
      const r = byUrl.get(relayKey(url))
      return r ? patchFromSnapshot(r) : null
    },
    listMonitors: async () =>
      snap.monitors.map(
        (m): MonitorInfo => ({
          pubkey: m.pubkey,
          frequency: m.frequency,
          lastSeen: m.lastReport,
          checks: m.checks,
          geo: m.geo,
        }),
      ),
  }
}
