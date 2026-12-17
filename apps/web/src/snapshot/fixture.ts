import { aggregate } from './aggregate.ts'
import { NOSTRWATCH_MONITORS } from './monitors.ts'
import type { RawEvent, Snapshot } from './schema.ts'

export interface Nip66Sample {
  recordedAt: string
  relays: string[]
  indexers: string[]
  events: RawEvent[]
}

/** The committed offline fixture: the recorded sample aggregated with the nostr.watch monitors. */
export function buildFixtureSnapshot(sample: Nip66Sample): Snapshot {
  const monitors = Object.keys(NOSTRWATCH_MONITORS)
  const s = aggregate(sample.events, {
    monitors,
    named: NOSTRWATCH_MONITORS,
    leniency: 1.2,
    fetchedAt: sample.recordedAt,
    source: 'fixture',
    sources: { relays: [...sample.relays], indexers: [...sample.indexers] },
  })
  return s
}
