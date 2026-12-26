import type { Snapshot } from '../snapshot/schema.ts'
import { npub, softwareSlug } from '../seo/routes.ts'
import {
  RELAY_STATES,
  SEARCH_DATA_VERSION,
  type OperatorRow,
  type RelayRow,
  type SearchData,
  type SoftwareRow,
} from './data.ts'

/** The site search's data from the build snapshot (pages/search.json.ts). */
export function searchData(snap: Snapshot): SearchData {
  const operators: OperatorRow[] = snap.operators.map((o) => [
    o.pubkey,
    npub(o.pubkey),
    o.name,
    o.nip05 ?? null,
  ])
  const opIndex = new Map(snap.operators.map((o, i) => [o.pubkey, i]))
  // an operator's own list also names its relays, for a relay whose report carries no operator
  const opByRelay = new Map<string, number>()
  snap.operators.forEach((o, i) => o.relays.forEach((url) => opByRelay.set(url, i)))

  const software: SoftwareRow[] = snap.software.map((s) => [s.family, softwareSlug(s.family)])
  const swIndex = new Map(snap.software.map((s, i) => [s.family, i]))

  const relays: RelayRow[] = snap.relays.map((r) => [
    r.url,
    r.name,
    (r.software.family != null ? swIndex.get(r.software.family) : undefined) ?? -1,
    (r.operator != null ? opIndex.get(r.operator) : undefined) ?? opByRelay.get(r.url) ?? -1,
    r.cc,
    RELAY_STATES.indexOf(r.state),
    r.nips,
  ])
  return { v: SEARCH_DATA_VERSION, relays, operators, software }
}
