/**
 * Synthesizes fixtures/changes.synthetic.json: kind 1066 checks with `C` tags, as a relaymon with the change index
 * publishes them. Relay documents come from the recorded sample, edited into a short history; the tags come from
 * relaymon's own observeRelayInfo, so the fixture follows the producer. The events are unsigned (sig ''), like the
 * stripped reports in the sample. Deterministic.
 * Run: node --experimental-strip-types scripts/fixtures-changes.ts, then scripts/fixtures-snapshot.ts
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { getEventHash } from 'nostr-tools/pure'
import { observeRelayInfo } from '../../relaymon/src/delta/change-index.ts'
import type { RawEvent } from '../src/snapshot/schema.ts'

type Doc = Record<string, unknown>
type Step = [hoursBefore: number, doc: (d: Doc) => Doc]

const root = fileURLToPath(new URL('../', import.meta.url))
const sample = JSON.parse(readFileSync(`${root}fixtures/nip66.sample.json`, 'utf8')) as { events: RawEvent[] }
const MONITOR = '9bbbb845e5b6c831c29789900769843ab43bb5047abe697870cb50b6fc9bf923' // amsterdam
const at = Math.max(...sample.events.filter((e) => e.kind === 30166).map((e) => e.created_at))

const failed = () => ({})
const same = (d: Doc) => d
const without = (key: string) => (d: Doc) => Object.fromEntries(Object.entries(d).filter(([k]) => k !== key))

/** The first step of each relay is the baseline: a monitor publishes no change for it. */
const HISTORY: Record<string, Step[]> = {
  // two upgrades in a day: one change, from the first version to the last
  'wss://plebchain.club/': [
    [23, (d) => ({ ...d, version: '0.7.1.0340' })],
    [16, (d) => ({ ...d, version: '0.7.1.0342' })],
    [2, same],
  ],
  // several fields in one check
  'wss://relay.nostrcheck.me/': [
    [23, (d) => ({ ...without('self')(d), version: '0.7.1.0342', supported_nips: [1, 2, 4, 9, 11, 13, 22] })],
    [3, (d) => ({ ...d, supported_nips: [1, 2, 4, 9, 11, 13, 42, 77] })],
  ],
  // the owner key goes, and the name changes
  'wss://relay.nostriches.club/': [
    [23, (d) => ({ ...d, name: 'nostriches' })],
    [5, without('pubkey')],
  ],
  // the document fails to load once and comes back: nothing changed
  'wss://nostr.now/': [
    [23, same],
    [13, failed],
    [12, same],
  ],
  // an upgrade rolled back: nothing changed over the day
  'wss://search.nos.today/': [
    [23, same],
    [10, (d) => ({ ...d, version: 'v0.2.0' })],
    [8, same],
  ],
}

const events: RawEvent[] = []
for (const [url, steps] of Object.entries(HISTORY)) {
  const report = sample.events.find(
    (e) => e.kind === 30166 && e.content && e.tags.some((t) => t[0] === 'd' && t[1] === url),
  )
  if (!report) throw new Error(`no recorded document for ${url}`)
  const recorded = JSON.parse(report.content) as Doc
  let previous: Doc | undefined
  for (const [hours, edit] of steps) {
    const { info, changeTags } = observeRelayInfo(
      previous as never,
      {
        data: edit(recorded),
        duration: 1,
      } as never,
    )
    previous = info as Doc
    const e = {
      kind: 1066,
      pubkey: MONITOR,
      created_at: at - hours * 3600,
      content: '',
      tags: [['r', url], ...changeTags, ['client', '@nostrwatch/relaymon']],
    }
    if (changeTags.length) events.push({ id: getEventHash(e), ...e, sig: '' })
  }
}
writeFileSync(
  `${root}fixtures/changes.synthetic.json`,
  JSON.stringify({ source: 'synthesized: scripts/fixtures-changes.ts', events }, null, 1) + '\n',
)
console.log(`fixture: ${events.length} checks with changes`)
