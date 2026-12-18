// Where a comparison's values come from, in the relays table's own order: the table's rows (judged with the visitor's
// freshness and monitors), then its current-state chain over them; a relay the table doesn't have is looked up live.
import { verifyEvent } from 'applesauce-core/helpers/event'
import { relayPath } from '../../domain/relay-path.ts'
import { prefs } from '../../prefs/store.ts'
import { getRuntime } from '../../runtime/store.ts'
import { operatorLabel } from '../../seo/routes.ts'
import { relayKey, type RelayPatch } from '../../sources/contract.ts'
import { healthLog } from '../../sources/health-log.ts'
import { liveAuthors } from '../../sources/monitors.ts'
import { patchesFrom30166 } from '../../sources/nip66.ts'
import { lookupRelay, type LiveRelay, type LookupPool } from '../../sources/relay-lookup.ts'
import { nip66Since, runStateChain } from '../../sources/state-chain.ts'
import { rejudge, toRow, toRows, type RelayRow } from '../../table/row.ts'
import { mergePatch } from '../relays/live.ts'
import { readingsOf, type Readings } from './model.ts'

export type CompareSources = {
  snapshotAt: number
  freqs: ReadonlyMap<string, number>
  /** the NIP-66 relays, and where profiles are read */
  live: string[]
  indexers: string[]
  /** the build's monitors, used until the visitor chooses their own */
  monitors: string[]
  restBase?: string
}

const nowS = () => Math.floor(Date.now() / 1000)
const multiplier = () => prefs().get('nip66.freshness') as number
const nip66On = () => (prefs().get('sources.enabled') as string[]).includes('nip66')

async function json(path: string): Promise<{ data?: unknown } | null> {
  try {
    const res = await fetch(path)
    return res.ok ? ((await res.json()) as { data?: unknown }) : null
  } catch {
    return null
  }
}

/** The table's rows by relay key; empty when they can't be read (every relay is then looked up live). */
export async function tableRows(s: CompareSources): Promise<Map<string, RelayRow>> {
  const chosen = (prefs().get('monitors.selected') as string[]) ?? []
  const only = chosen.length ? new Set(chosen.map((pk) => pk.slice(0, 8))) : null
  const rows = toRows((await json('/relays/data.json'))?.data)
  return new Map(rejudge(rows, multiplier(), s.snapshotAt || nowS(), only).map((r) => [relayKey(r.url), r]))
}

/** The current values the table would show by now, as patches by relay key. Empty when the visitor paused live data. */
export async function currentPatches(s: CompareSources): Promise<Map<string, RelayPatch>> {
  const p = prefs()
  if (p.get('table.live') === false || !s.live.length) return new Map()
  const out = await runStateChain({
    order: p.get('sources.order') as string[],
    enabled: p.get('sources.enabled') as string[],
    restBase: s.restBase,
    nip66: nip66Since(
      getRuntime().pool as never,
      s.live,
      liveAuthors(p.get('monitors.selected'), s.monitors),
      s.snapshotAt || nowS() - 3600,
      (evs) => patchesFrom30166(evs, nowS(), { freqs: s.freqs, multiplier: multiplier() }),
      verifyEvent,
    ),
    log: healthLog(),
  })
  const served = out.source === 'rest' || out.source === 'cvm' // judged server-side (RelaysView does the same)
  return new Map(out.patches.map((x) => [relayKey(x.url), served ? { ...x, reports: [] } : x]))
}

export const patched = (row: RelayRow, p: RelayPatch | undefined): RelayRow =>
  p ? mergePatch(row, p, { multiplier: multiplier(), now: nowS() }).row : row

/** The open readings the relay's own page has. */
export const pageReadings = async (url: string): Promise<Readings | null> => {
  const page = (await json(`${relayPath(url)}data.json`))?.data as { rttSeries?: unknown } | undefined
  return readingsOf(page?.rttSeries)
}

export type Looked = { row: RelayRow; readings: Readings | null }
const looked = ({ relay, snap }: LiveRelay): Looked | null => {
  const op = relay.operator
  const name = op ? snap.operators.find((o) => o.pubkey === op)?.name : null
  const row = toRow({ ...relay, operator: op ? operatorLabel(op, name) : null })
  return row && { row, readings: readingsOf(relay.rttSeries) }
}

/** The relay as the monitors report it now, or null. `onUpdate` hears it before its history is in. */
export async function liveRelay(
  url: string,
  s: CompareSources,
  onUpdate: (r: Looked) => void = () => {},
): Promise<Looked | null> {
  if (!nip66On()) return null
  const got = await lookupRelay(
    {
      pool: getRuntime().pool as unknown as LookupPool,
      relays: s.live,
      indexers: s.indexers,
      url,
      monitors: liveAuthors(prefs().get('monitors.selected'), s.monitors),
      multiplier: multiplier(),
      verify: verifyEvent,
    },
    (r) => {
      const x = looked(r)
      if (x) onUpdate(x)
    },
  )
  return got && looked(got)
}
