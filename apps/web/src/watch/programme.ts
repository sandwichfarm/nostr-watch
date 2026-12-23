import { normalizeRelayUrl } from '../domain/relay-path.ts'
import { WatchDirector, type Batch } from './director.ts'
import type { WatchEvent, WatchSeed, WatchRelay } from './model.ts'
import { watchBatchSize, watchDefaults, watchRanges } from './preferences.ts'
import type { Kind } from './scene.ts'

export interface Showing extends Batch {
  replay: boolean
}

type Archive = Map<string, Batch>

function add(archive: Archive, kind: Kind, key: string, event: WatchEvent) {
  const batch = archive.get(key) ?? { kind, key, events: [] }
  batch.events.push(event)
  archive.set(key, batch)
}

function bySize(archive: Archive): Archive {
  return new Map([...archive].sort((a, b) => b[1].events.length - a[1].events.length))
}

/** The replay library is separate from pending activity. Browsing an old group never
 * synthesizes a new check, a new software version or a launch. */
export class Programme {
  readonly director: WatchDirector
  readonly overview
  readonly stations
  readonly points
  private readonly archive: Record<Kind, Archive> = {
    checks: new Map(),
    sweep: new Map(),
    init: new Map(),
    update: new Map(),
    version: new Map(),
  }
  private last = new Map<Kind, string>()
  private readonly orbit = new Map<string, WatchEvent>()

  constructor(seed: WatchSeed, authors: string[]) {
    this.director = new WatchDirector(seed)
    const allowed = new Set(authors)
    this.stations = seed.monitors.filter((m) => !allowed.size || allowed.has(m.key))
    const observed = new Set<WatchRelay>()
    const times: number[] = []
    let checks = 0
    for (const [i, j, at, ms] of seed.observations) {
      const relay = seed.relays[i]!
      const monitor = seed.monitors[j]!
      if (allowed.size && !allowed.has(monitor.key)) continue
      const event: WatchEvent = { kind: 'check', at, relay, monitor, ms }
      observed.add(relay)
      checks++
      if (ms !== null) times.push(ms)
      add(this.archive.checks, 'checks', relay.operator ?? '', event)
      add(this.archive.sweep, 'sweep', monitor.key, event)
      this.indexSatellite(event)
    }
    this.archive.checks = bySize(this.archive.checks)
    this.archive.sweep = bySize(this.archive.sweep)
    this.points = [...observed].flatMap((r) => (r.geo ? [r.geo] : []))
    times.sort((a, b) => a - b)
    const networks = new Map<string, { name: string; seen: number; total: number }>()
    for (const r of seed.relays) {
      const item = networks.get(r.network) ?? { name: r.network, seen: 0, total: 0 }
      item.total++
      if (observed.has(r)) item.seen++
      networks.set(r.network, item)
    }
    this.overview = {
      at: seed.at,
      relays: observed.size,
      checks,
      operators: this.archive.checks.size - Number(this.archive.checks.has('')),
      median: times.length
        ? Math.round((times[(times.length - 1) >> 1]! + times[times.length >> 1]!) / 2)
        : null,
      networks: [...networks.values()].sort((a, b) => b.total - a.total),
    }
    const updates = new Map<string, WatchEvent>()
    const byUrl = new Map(seed.relays.map((r) => [r.url, r]))
    for (const change of seed.changes) {
      if (allowed.size && !allowed.has(change.monitor)) continue
      const relay = byUrl.get(normalizeRelayUrl(change.url) ?? '')
      const monitor = seed.monitors.find((m) => m.key === change.monitor)
      if (!relay || !monitor) continue
      const event = updates.get(relay.url)
      if (!event) {
        if (updates.size < watchRanges.batchSize.max)
          updates.set(relay.url, {
            kind: 'update',
            at: change.at,
            relay,
            monitor,
            ms: null,
            changes: [change],
          })
      } else if (
        event.at === change.at &&
        event.monitor.key === monitor.key &&
        !event.changes?.some((c) => c.field === change.field)
      ) {
        event.changes?.push(change)
      }
    }
    if (updates.size) this.archive.update.set('', { kind: 'update', key: '', events: [...updates.values()] })
  }

  private indexSatellite(event: WatchEvent) {
    if (event.relay.geo) return
    const key = event.relay.network
    if (!this.orbit.has(key) || this.orbit.get(key)!.at < event.at) this.orbit.set(key, event)
  }

  satellite(index: number): Showing | null {
    const choices = [...this.orbit.values()]
    const event = choices[index % choices.length]
    if (!event) return null
    const key = event.relay.operator ?? ''
    return { kind: 'checks', key, events: [event], replay: true }
  }

  enqueue(event: WatchEvent) {
    this.director.enqueue(event)
    if (event.kind === 'check') this.indexSatellite(event)
  }

  groups(kind: Kind) {
    return [...new Set([...this.archive[kind].keys(), ...this.director.keys(kind)])]
  }

  show(kind: Kind, key?: string, batchSize: number = watchDefaults.batchSize): Showing {
    const archive = this.archive[kind]
    const pending = this.director.take(kind, key, batchSize)
    if (pending) {
      archive.set(pending.key, pending)
      this.last.set(kind, pending.key)
      // A long-running display only needs a bounded number of replays.
      if (archive.size > 1024) archive.delete(archive.keys().next().value!)
      return { ...pending, replay: false }
    }
    const group = key ?? this.last.get(kind) ?? [...archive.keys()].find(Boolean) ?? ''
    const replay = archive.get(group)
    if (replay) this.last.set(kind, group)
    const events = replay?.events ?? []
    return {
      kind,
      key: group,
      replay: true,
      events: kind === 'init' || kind === 'update' ? events.slice(0, watchBatchSize(batchSize)) : events,
    }
  }
}
