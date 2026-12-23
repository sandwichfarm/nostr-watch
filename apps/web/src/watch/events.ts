import type { NostrEvent } from 'applesauce-core/helpers'
import { text, pubkey, networkSlug, shortKey } from '../domain/format.ts'
import { normalizeRelayUrl } from '../domain/relay-path.ts'
import { networkOf } from '../domain/relay-network.ts'
import { softwareFamily } from '../domain/software-view.ts'
import { decodeGeohash, label, tagValues } from '../snapshot/aggregate.ts'
import { changeTags, toChange, type RelayChange } from '../snapshot/changes.ts'
import { placeRelay, type Station, type WatchEvent, type WatchRelay, type WatchSeed } from './model.ts'

const MAX_RECENT = 4096
const tag = (e: NostrEvent, name: string) => tagValues(e, name)[0]
const ms = (value: string | undefined) => {
  const n = value && /^\d+$/.test(value) ? Number(value) : NaN
  return Number.isSafeInteger(n) ? n : null
}

function infoOf(content: string): Record<string, unknown> {
  try {
    const info: unknown = JSON.parse(content)
    if (info && typeof info === 'object' && !Array.isArray(info)) return info as Record<string, unknown>
  } catch {
    /* A report need not carry a NIP-11 document. */
  }
  return {}
}

function emptyRelay(url: string): WatchRelay {
  return { url, operator: null, network: networkOf(url), geo: null, cc: null, family: null, version: null }
}

/** A verified 30166 reports a relay; the event author is the monitor, not its operator. */
function reportRelay(e: NostrEvent, prior: WatchRelay): WatchRelay {
  const info = infoOf(e.content)
  const reportedFamily = softwareFamily(text(tag(e, 's') ?? info.software, 1024))
  const family = reportedFamily ?? prior.family
  // A missing report version is unknown; only an explicit observation can detect a new version.
  const version = text(label(e, 'nip11.version'), 200) || text(info.version, 200) || null
  const coordinates = tagValues(e, 'g')
    .filter((g) => g.length <= 12)
    .sort((a, b) => b.length - a.length || a.localeCompare(b))
    .map(decodeGeohash)
    .find((g) => g !== null)
  const cc = e.tags.find((t) => t[0] === 'l' && t[2] === 'countryCode' && /^[a-z]{2}$/i.test(t[1] ?? ''))?.[1]
  return placeRelay({
    ...prior,
    operator: pubkey(info.pubkey) || tagValues(e, 'p').find((p) => Boolean(pubkey(p))) || prior.operator,
    network: networkSlug(tag(e, 'n')?.toLowerCase()) || prior.network,
    geo: coordinates ?? prior.geo,
    cc: cc?.toUpperCase() ?? prior.cc,
    family,
    version,
  })
}

function updateRelay(e: NostrEvent, prior: WatchRelay, changes: RelayChange[], init: boolean): WatchRelay {
  const value = (field: RelayChange['field']) => changes.find((change) => change.field === field)?.to
  const software = init ? tag(e, '+software') : value('software')
  const family = software === undefined ? prior.family : softwareFamily(text(software, 1024))
  const version = init ? tag(e, '+version') : value('version')
  const operator = init ? tag(e, '+pubkey') : value('pubkey')
  return placeRelay({
    ...prior,
    operator: operator === undefined ? prior.operator : pubkey(operator) || null,
    family,
    version:
      version === undefined ? (family === prior.family ? prior.version : null) : text(version, 200) || null,
  })
}

/** Decode signed, selected monitor events using the snapshot for fields the report omits. */
export function eventDecoder(seed: WatchSeed): (event: NostrEvent) => WatchEvent | null {
  const relays = new Map(seed.relays.map((r) => [normalizeRelayUrl(r.url), r]))
  const monitors = new Map(seed.monitors.map((m) => [m.key, m]))
  const recent = new Map<string, { relay: WatchRelay; at: number }>()
  const station = (key: string): Station => monitors.get(key) ?? { key, name: shortKey(key), geo: null }

  return (e) => {
    if (e.kind !== 30166 && e.kind !== 1066) return null
    const url = normalizeRelayUrl(tag(e, e.kind === 30166 ? 'd' : 'r'))
    if (!url) return null
    const cached = recent.get(url)
    const base = {
      ...(cached && cached.at <= e.created_at ? cached.relay : (relays.get(url) ?? emptyRelay(url))),
      url,
    }
    let event: WatchEvent
    const monitor = station(e.pubkey)
    const at = e.created_at
    const offline = e.kind === 1066 && tag(e, 'retry') !== undefined
    const open = offline ? null : ms(tag(e, 'rtt-open'))
    if (e.kind === 30166) {
      event = { kind: 'check', at, relay: reportRelay(e, base), monitor, ms: open }
    } else {
      const init = e.tags.some(([name, value]) => name === 'O' && value === 'init')
      const changes =
        init || offline
          ? []
          : changeTags(e.tags)
              .filter((p) => p.from === undefined || p.from !== p.to)
              .map((p): RelayChange => ({ url, monitor: e.pubkey, at, field: p.field, ...toChange(p) }))
      if (!init && !changes.length) return null
      const relay = offline ? placeRelay(base) : updateRelay(e, base, changes, init)
      event = {
        kind: init ? 'init' : 'update',
        at,
        relay,
        monitor,
        ms: open,
        ...(changes.length ? { changes } : {}),
      }
    }
    // Older catch-up events may be displayed, but must not overwrite newer live context.
    if (!cached || at >= cached.at) {
      recent.delete(url)
      recent.set(url, { relay: event.relay, at })
      if (recent.size > MAX_RECENT) recent.delete(recent.keys().next().value!)
    }
    return event
  }
}
