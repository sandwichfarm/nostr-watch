import { aggregate } from './aggregate.ts'
import { NOSTRWATCH_MONITORS } from './monitors.ts'
import type { RawEvent, Snapshot } from './schema.ts'

export interface Nip66Sample {
  recordedAt: string
  relays: string[]
  indexers: string[]
  events: RawEvent[]
}

/** The committed test fixture: the recorded sample aggregated as a NIP-66 snapshot, judged at the newest report. */
export function buildFixtureSnapshot(sample: Nip66Sample): Snapshot {
  return aggregate(sample.events, {
    monitors: Object.keys(NOSTRWATCH_MONITORS),
    named: NOSTRWATCH_MONITORS,
    multiplier: 1.1,
    fetchedAt: sample.recordedAt,
    source: 'fixture',
    mode: 'fixture',
    sources: { relays: [...sample.relays], indexers: [...sample.indexers] },
  })
}
