import { groupRows } from './rotation.ts'
import { hueOf } from '../../../../packages/napplets/kit/hue.ts'
import { shortKey, text } from '../domain/format.ts'
import { hslToHex } from '../domain/pastel.ts'
import type { RelayChange } from '../snapshot/changes.ts'
import type { Station, WatchEvent, WatchSeed } from './model.ts'
import { watchBatchSize, watchDefaults } from './preferences.ts'
import type { Showing } from './programme.ts'
import type { Marker, Row, Scene } from './scene.ts'

export const scenes = {
  checks: {
    name: 'Operator Spotlight',
    color: '#ffae61',
    flat: false,
    tag: '30166',
    label: 'In focus',
    unit: 'check',
    waiting: 'Waiting for relay checks from the selected monitors.',
  },
  sweep: {
    name: 'Monitor Sweep',
    color: '#6fdeff',
    flat: true,
    tag: '30166',
    label: 'Monitor path',
    unit: 'check',
    waiting: 'Waiting for a monitor to report its checks.',
  },
  init: {
    name: 'New Relays',
    color: '#a8f976',
    flat: false,
    tag: '1066 · INIT',
    label: 'New relay',
    unit: 'relay',
    waiting: 'A relay appears here when a monitor records it for the first time.',
  },
  update: {
    name: 'Relay Updates',
    color: '#ff9d67',
    flat: true,
    tag: '1066 · C',
    label: 'Updated',
    unit: 'update',
    waiting: 'Waiting for changes to relay software, identity or supported NIPs.',
  },
  version: {
    name: 'New Versions',
    color: '#a7b6ff',
    flat: true,
    tag: 'Software',
    label: 'New version',
    unit: 'version',
    waiting: 'A version appears here the first time it is reported outside the software snapshot.',
  },
  overview: { name: 'Network Overview', color: '#66ffd0', flat: false, tag: '', label: '' },
} satisfies Record<
  Scene,
  { name: string; color: string; flat: boolean; tag: string; label: string; unit?: string; waiting?: string }
>

export function marker(station: Station): Marker {
  // The same dark-scheme colour as nameColour in the monitor napplets.
  return { ...station, tone: hslToHex(hueOf(station.key), 85, 66) }
}

export function networkName(network: string) {
  const labels: Record<string, string> = {
    clearnet: 'Clearnet',
    tor: 'Tor',
    i2p: 'I2P',
    fips: 'FIPS',
    loki: 'Loki',
  }
  return Object.hasOwn(labels, network) ? labels[network]! : text(network, 12)
}

export function displayUrl(url: string) {
  const name = url.replace(/^wss?:\/\//, '').replace(/\/$/, '')
  return name.length > 33 ? name.slice(0, 16) + '…' + name.slice(-12) : name
}

export const fieldName = {
  software: 'Software',
  version: 'Version',
  pubkey: 'Operator',
  self: 'Relay key',
  nips: 'NIPs',
  name: 'Name',
}

export function diff(change: RelayChange) {
  const value = (v?: string | null) => (v === null ? 'Unset' : text(v) || 'Not reported')
  const nips = (values?: number[]) => values?.map((v) => 'NIP-' + v).join(', ') || ''
  if (change.field === 'nips') return { before: nips(change.removed), after: nips(change.added) }
  return {
    before: change.from === undefined && change.to === undefined ? '' : value(change.from),
    after: change.to === undefined ? '' : value(change.to),
  }
}

export interface Detail extends Row {
  event: WatchEvent
  place: string
}

function median(reports: WatchEvent[]) {
  const times = reports.flatMap((e) => (e.ms === null ? [] : [e.ms])).sort((a, b) => a - b)
  return times.length ? Math.round((times[(times.length - 1) >> 1]! + times[times.length >> 1]!) / 2) : null
}

const regions = new Intl.DisplayNames(['en'], { type: 'region' })

function detail(reports: WatchEvent[]): Detail {
  const event = reports.reduce((a, b) => (a.at > b.at ? a : b))
  const { url, geo, cc, network } = event.relay
  const country = cc && /^[A-Z]{2}$/.test(cc) ? regions.of(cc) : null
  const latest = new Map<string, WatchEvent>()
  for (const report of reports) {
    const previous = latest.get(report.monitor.key)
    if (!previous || report.at >= previous.at) latest.set(report.monitor.key, report)
  }
  return {
    url,
    name: displayUrl(url),
    geo,
    cc,
    network,
    ms: median(reports),
    event,
    monitors: [...latest.values()].map((e) => ({ ...marker(e.monitor), ms: e.ms })),
    place: geo ? country || 'Located' : network === 'clearnet' ? 'Unknown' : networkName(network),
  }
}

/** Show distinct destinations first. Keep a private or unlocated endpoint in
 * the sweep when one was reported. Totals always use the whole collection. */
function sample(rows: Detail[], limit: number) {
  if (rows.length <= limit) return rows
  const unique = new Map<string, Detail>()
  for (const row of rows) {
    const key = row.geo ? (row.cc ?? row.geo.join(',')) : 'orbit'
    if (!unique.has(key)) unique.set(key, row)
  }
  const picked = [...new Set([...unique.values(), ...rows])].slice(0, limit)
  const satellite = unique.get('orbit')
  if (satellite && !picked.includes(satellite)) picked[limit - 1] = satellite
  return picked
}

export function present(seed: WatchSeed, showing: Showing, batchSize: number = watchDefaults.batchSize) {
  const { kind, key, events } = showing
  const byUrl = new Map<string, WatchEvent[]>()
  for (const event of events) {
    const group = byUrl.get(event.relay.url)
    if (group) group.push(event)
    else byUrl.set(event.relay.url, [event])
  }
  const all = [...byUrl.values()].map(detail)
  const limit = watchBatchSize(batchSize)
  // Avoid flashing through dozens of destinations in a single spotlight.
  let rows = all
  if (kind === 'checks' || kind === 'sweep') rows = sample(all, groupRows(kind, all.length, limit))
  else if (kind === 'version') rows = sample(all, limit)
  else rows = all.slice(0, limit)
  const monitor = kind === 'sweep' && events.length ? marker(events[0]!.monitor) : null
  const family = events[0]?.relay.family ?? ''
  const version = events[0]?.relay.version ?? ''
  const familyName = family.toLowerCase()
  const familyUrls = new Set(
    kind === 'version'
      ? seed.relays.filter((r) => r.family?.toLowerCase() === familyName).map((r) => r.url)
      : [],
  )
  if (kind === 'version') for (const url of byUrl.keys()) familyUrls.add(url)
  const total = familyUrls.size
  return {
    ...showing,
    rows,
    monitor,
    operator: key ? seed.operators[key] || shortKey(key) : 'Unknown',
    monitors: new Set(events.map((e) => e.monitor.key)).size,
    operators: new Set(events.map((e) => e.relay.operator).filter(Boolean)).size,
    countries: new Set(all.map((r) => r.cc).filter(Boolean)).size,
    relays: all.length,
    maxTime: Math.max(1, ...rows.map((r) => r.ms ?? 0)),
    family,
    version,
    total,
    percent: total ? (100 * all.length) / total : 0,
    versionPoints: kind === 'version' ? all.flatMap((r) => (r.geo ? [r.geo] : [])) : [],
  }
}

export type Panel = ReturnType<typeof present>
