import { normalizeRelayUrl } from '../domain/relay-path.ts'
import type { RelayChange } from '../snapshot/changes.ts'
import type { WatchEvent, WatchSeed } from './model.ts'
import { watchBatchSize, watchDefaults } from './preferences.ts'
import { kinds, type Kind } from './scene.ts'

export interface Batch {
  kind: Kind
  key: string
  events: WatchEvent[]
}

type Pending = { key: string; event: WatchEvent }
type ParticipantKind = 'checks' | 'sweep'

// Retain a large live window even when paused, with a separate bounded history
// so retransmissions after a scene has played do not refill its badge.
const MAX_PENDING = 12_000
const MAX_HISTORY = 48_000
// Keep enough version history to consume an entire pending queue in one flush.
const MAX_VERSIONS = MAX_PENDING

function remember<K, V>(map: Map<K, V>, key: K, value: V, limit = MAX_HISTORY) {
  map.delete(key)
  map.set(key, value)
  if (map.size > limit) map.delete(map.keys().next().value!)
}

function versionKey(family: string | null, version: string | null): string | null {
  const unknown =
    /^(?:[-–—?]+|unknown|none|null|undefined|n\/?a|unspecified|latest|dev(?:elopment)?|main|master|head|snapshot)$/i
  family = family?.trim().toLowerCase() || null
  version = version?.trim() || null
  if (
    !family ||
    !version ||
    unknown.test(family) ||
    unknown.test(version) ||
    /^0\.0\.0(?:[-+]dev.*)?$/i.test(version)
  )
    return null
  return `${family} ${version}`
}

function mergeChange(first: RelayChange, last: RelayChange): RelayChange | null {
  if (last.field === 'nips') {
    if (!first.added || !first.removed || !last.added || !last.removed) {
      return { url: last.url, field: last.field, monitor: last.monitor, at: last.at }
    }
    const added = new Set(first.added)
    const removed = new Set(first.removed)
    for (const n of last.added) {
      if (!removed.delete(n)) added.add(n)
    }
    for (const n of last.removed) {
      if (!added.delete(n)) removed.add(n)
    }
    return added.size || removed.size
      ? { ...last, added: [...added].sort((a, b) => a - b), removed: [...removed].sort((a, b) => a - b) }
      : null
  }
  if (last.to === undefined) return last
  if (first.from === last.to) return null
  return { ...last, from: first.from }
}

/**
 * The live inbox. Scenes consume their own batches independently; insertion
 * order puts groups that have been waiting longest ahead of newly active groups.
 */
export class WatchDirector {
  private readonly queues: Record<Kind, Map<string, Pending>> = {
    checks: new Map(),
    sweep: new Map(),
    init: new Map(),
    update: new Map(),
    version: new Map(),
  }
  private readonly reports = new Map<string, number>()
  private readonly initialized = new Map<string, true>()
  private readonly fields = new Map<string, RelayChange>()
  private readonly transitions = new Map<string, true>()
  private readonly nips = new Map<string, boolean>()
  private readonly seedVersions = new Set<string>()
  private readonly shownVersions = new Map<string, true>()
  private readonly played: Record<ParticipantKind, Map<string, number>> = {
    checks: new Map(),
    sweep: new Map(),
  }
  private playOrder = 0
  private readonly versionSince: number

  constructor(seed: Pick<WatchSeed, 'software'> & Partial<Pick<WatchSeed, 'at'>>) {
    this.versionSince = seed.at ?? -Infinity
    for (const software of seed.software) {
      for (const version of Object.keys(software.versions)) {
        const key = versionKey(software.family, version)
        if (key) this.seedVersions.add(key)
      }
    }
  }

  private put(kind: Kind, id: string, key: string, event: WatchEvent) {
    const queue = this.queues[kind]
    // Updating a pending report retains its place in line.
    queue.set(id, { key, event })
    if (queue.size > MAX_PENDING) queue.delete(queue.keys().next().value!)
  }

  enqueue(event: WatchEvent): void {
    const url = normalizeRelayUrl(event.relay.url)
    if (!url) return
    event = { ...event, relay: { ...event.relay, url } }

    if (event.kind === 'check') {
      const pair = JSON.stringify([event.monitor.key, url])
      if (event.at <= (this.reports.get(pair) ?? -Infinity)) return
      remember(this.reports, pair, event.at)
      this.put('checks', pair, event.relay.operator ?? '', event)
      this.put('sweep', pair, event.monitor.key, event)
      this.enqueueVersion(event)
    } else if (event.kind === 'init') {
      if (this.initialized.has(url)) return
      remember(this.initialized, url, true)
      this.put('init', url, '', event)
    } else {
      this.enqueueChanges(event)
      if (event.changes?.some((c) => c.field === 'version' && c.to && c.to === event.relay.version))
        this.enqueueVersion(event)
    }
  }

  private enqueueVersion(event: WatchEvent) {
    if (event.at <= this.versionSince) return
    const key = versionKey(event.relay.family, event.relay.version)
    if (!key || this.seedVersions.has(key) || this.shownVersions.has(key)) return
    const id = JSON.stringify([key, event.relay.url])
    const prior = this.queues.version.get(id)?.event
    if (!prior || prior.at < event.at) this.put('version', id, key, event)
  }

  /** Accept distinct field outcomes, even when several monitors report the same transition. */
  private observeChange(change: RelayChange): RelayChange | null {
    const id = JSON.stringify([change.url, change.field])
    const previous = this.fields.get(id)
    if (previous && change.at <= previous.at) return null

    if (change.field === 'nips' && change.added && change.removed) {
      // A second monitor can report overlapping NIP lists. Count each newly
      // observed membership change once.
      const fresh = (values: number[], supported: boolean) =>
        [...new Set(values)].filter((nip) => {
          const key = JSON.stringify([change.url, nip])
          if (this.nips.get(key) === supported) return false
          remember(this.nips, key, supported)
          return true
        })
      const added = fresh(change.added, true)
      const removed = fresh(change.removed, false)
      if (!added.length && !removed.length) return null
      change = { ...change, added, removed }
    } else if (change.to !== undefined) {
      if (change.from === change.to || previous?.to === change.to) return null
      const transition = JSON.stringify([id, change.from, change.to])
      // A lagging monitor may observe a transition we have already seen. A
      // transition from the current value can of course recur after a reversion.
      if (
        previous &&
        previous.monitor !== change.monitor &&
        previous.to !== change.from &&
        this.transitions.has(transition)
      )
        return null
      remember(this.transitions, transition, true)
    } else if (
      previous &&
      previous.to === undefined &&
      !previous.added &&
      previous.monitor !== change.monitor
    ) {
      // Oversize values are omitted by the producer. Cross-monitor duplicates
      // with no outcome to distinguish are consolidated.
      return null
    }

    remember(this.fields, id, change)
    return change
  }

  private enqueueChanges(event: WatchEvent) {
    const url = event.relay.url
    const prior = this.queues.update.get(url)?.event
    const changes = new Map(prior?.changes?.map((change) => [change.field, change]))
    let changed = false
    for (const raw of event.changes ?? []) {
      const next = this.observeChange({ ...raw, url })
      if (!next) continue
      changed = true
      const first = changes.get(next.field)
      const net = first ? mergeChange(first, next) : next
      if (net) changes.set(net.field, net)
      else changes.delete(next.field)
    }
    if (!changed) return
    if (!changes.size) this.queues.update.delete(url)
    else
      this.put('update', url, '', {
        ...(prior && prior.at > event.at ? prior : event),
        changes: [...changes.values()],
      })
  }

  count(kind: Kind): number {
    return kind === 'version' ? this.keys(kind).length : this.queues[kind].size
  }

  /** Clear this scene's pending groups, preserving the deduplication history. */
  flush(kind: Kind): void {
    if (kind === 'version') {
      for (const key of this.keys(kind)) remember(this.shownVersions, key, true, MAX_VERSIONS)
    }
    this.queues[kind].clear()
  }

  next(after?: Kind): Kind | null {
    const start = after === undefined ? 0 : kinds.indexOf(after) + 1
    for (let offset = 0; offset < kinds.length; offset++) {
      const kind = kinds[(start + offset) % kinds.length]!
      if (this.queues[kind].size) return kind
    }
    return null
  }

  keys(kind: Kind): string[] {
    return [...new Set([...this.queues[kind].values()].map((item) => item.key))]
  }

  /** Pending participants, with distinct destinations, in least-recently-shown order. */
  groups(kind: ParticipantKind): { key: string; relays: number }[] {
    const groups = new Map<string, Set<string>>()
    for (const { key, event } of this.queues[kind].values()) {
      const relays = groups.get(key) ?? new Set<string>()
      relays.add(event.relay.url)
      groups.set(key, relays)
    }
    const played = this.played[kind]
    return Array.from(groups, ([key, relays]) => ({ key, relays: relays.size })).sort(
      (a, b) =>
        (played.get(a.key) ?? 0) - (played.get(b.key) ?? 0) || Number(a.key === '') - Number(b.key === ''),
    )
  }

  take(kind: Kind, key?: string, batchSize: number = watchDefaults.batchSize): Batch | null {
    const queue = this.queues[kind]
    const chosen = key ?? queue.values().next().value?.key
    if (chosen === undefined) return null
    const limit = kind === 'init' || kind === 'update' ? watchBatchSize(batchSize) : Infinity
    const events: WatchEvent[] = []
    for (const [id, item] of queue) {
      if (chosen !== item.key) continue
      events.push(item.event)
      queue.delete(id)
      if (events.length === limit) break
    }
    if (!events.length) return null
    if (kind === 'version') remember(this.shownVersions, chosen, true, MAX_VERSIONS)
    if (kind === 'checks' || kind === 'sweep') remember(this.played[kind], chosen, ++this.playOrder)
    return { kind, key: chosen, events }
  }
}
