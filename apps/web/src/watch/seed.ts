import type { Snapshot } from '../snapshot/schema.ts'
import { text, shortKey } from '../domain/format.ts'
import { lightningAddress } from '../domain/lightning-address.ts'
import { normalizeRelayUrl } from '../domain/relay-path.ts'
import { placeRelay, type WatchSeed } from './model.ts'

/** Only the fields used on Watch. Keep the report matrix compact by indexing both endpoints. */
export function watchSeed(snap: Snapshot): WatchSeed {
  const { trends: _, ...network } = snap.network
  const monitors = snap.monitors.map(({ pubkey, name, geo }) => ({
    key: pubkey,
    name: text(name, 60) || shortKey(pubkey),
    geo,
  }))
  const station = new Map(monitors.map((m, i) => [m.key, i]))
  const observations: WatchSeed['observations'] = []
  const relays: WatchSeed['relays'] = []
  for (const r of snap.relays) {
    const url = normalizeRelayUrl(r.url)
    if (!url) continue
    for (const o of r.observations) {
      const index = station.get(o.monitor)
      if (index !== undefined) observations.push([relays.length, index, o.at, o.open])
    }
    relays.push(
      placeRelay({
        url,
        operator: r.operator,
        network: r.network,
        geo: r.geo,
        cc: r.cc,
        family: text(r.software.family) || null,
        version: text(r.software.version) || null,
      }),
    )
  }
  // Monitors outside the build selection can still have a report matrix.
  // Its snapshot time is a replay reference, never a new activity timestamp.
  const index = new Map(relays.map((relay, i) => [relay.url, i]))
  snap.monitors.forEach((m, j) => {
    for (const [url, open] of m.reports ?? []) {
      const i = index.get(normalizeRelayUrl(url) ?? '')
      if (i !== undefined) observations.push([i, j, snap.meta.snapshotAt, open])
    }
  })
  const lud16: Record<string, string> = {}
  for (const profile of [...snap.monitors, ...snap.operators]) {
    const address = lightningAddress(profile.lud16)
    if (address) lud16[profile.pubkey] = address
  }
  return {
    at: snap.meta.snapshotAt,
    network,
    relays,
    monitors,
    observations,
    operators: Object.fromEntries(
      snap.operators.map((o) => [o.pubkey, text(o.name, 60) || shortKey(o.pubkey)]),
    ),
    ...(Object.keys(lud16).length ? { lud16 } : {}),
    software: snap.software,
    changes: snap.changes?.slice(0, 200) ?? [],
  }
}
