import { aggregate } from './aggregate.ts'
import { DEFAULT_MONITORS } from '../config/defaults.ts'
import { NOSTRWATCH_MONITORS } from './monitors.ts'
import type { RawEvent, Snapshot } from './schema.ts'

export interface Nip66Sample {
  recordedAt: string
  relays: string[]
  indexers: string[]
  events: RawEvent[]
}

/**
 * The committed test fixture: the recorded sample aggregated as a NIP-66 snapshot, judged at the newest report.
 * `changes`: synthesized checks with `C` tags (scripts/fixtures-changes.ts); the recorded ones predate them.
 */
export function buildFixtureSnapshot(sample: Nip66Sample, changes: RawEvent[] = []): Snapshot {
  return aggregate([...sample.events, ...changes], {
    monitors: [...DEFAULT_MONITORS], // as the production build (scripts/snapshot.ts): the fleet and Fisherman
    named: NOSTRWATCH_MONITORS,
    multiplier: 1.1,
    fetchedAt: sample.recordedAt,
    source: 'fixture',
    mode: 'fixture',
    sources: { relays: [...sample.relays], indexers: [...sample.indexers] },
  })
}
