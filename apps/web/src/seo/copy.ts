// Page titles and descriptions built from the snapshot. Pure, so their wording and length are unit-tested.
// Titles get " · nostr.watch" appended by layouts/Base.astro.
import type { Snapshot, SnapshotRelay } from '../snapshot/schema.ts'
import { metaText } from './meta.ts'
import type { RelayTab } from './routes.ts'

export interface Copy {
  title: string
  description: string
}

const num = (n: number) => n.toLocaleString('en-US')
const count = (n: number, noun: string) => `${num(n)} ${noun}${n === 1 ? '' : 's'}`

export function homeCopy({ online, relays, monitors }: Snapshot['network']): Copy {
  return {
    title: 'Nostr relays: live status, uptime & latency',
    description: `${num(online)} of ${num(relays)} nostr relays online, measured by ${num(monitors)} NIP-66 monitors. Find and compare relays by uptime, latency, software, NIPs and country.`,
  }
}

export function relaysCopy({ online, relays }: Snapshot['network']): Copy {
  return {
    title: 'Nostr relay list: status, uptime & latency',
    description: `Browse ${num(relays)} nostr relays, ${num(online)} online now. Filter and sort by latency, uptime, software, supported NIPs, country, and paid or auth access.`,
  }
}

export function monitorsCopy(monitors: number): Copy {
  return {
    title: 'Nostr relay monitors',
    description: `${count(monitors, 'NIP-66 monitor')} measuring nostr relays from around the world: schedule, location, coverage and how well their results agree.`,
  }
}

export function operatorsCopy(operators: number): Copy {
  return {
    title: 'Nostr relay operators',
    description: `${count(operators, 'nostr relay operator')}: the relays each one runs, how many are online, and the software, countries and hosting behind them.`,
  }
}

export function softwareCopy(families: number): Copy {
  return {
    title: 'Nostr relay software',
    description: `${count(families, 'nostr relay implementation')} compared by deployments, network share, relays online, versions and operators.`,
  }
}

const regions = new Intl.DisplayNames('en', { type: 'region', fallback: 'none' })
/** The everyday country name for a relay's code ("the Netherlands"), else the name its monitors report. */
function countryOf({ cc, country }: Pick<SnapshotRelay, 'cc' | 'country'>): string {
  const name = (/^[a-z]{2}$/i.test(cc ?? '') && regions.of(cc!.toUpperCase())) || metaText(country, 40)
  return /^(United|Netherlands)/.test(name) ? `the ${name}` : name
}

/** wss is the norm, so only a ws relay names its scheme: the same host can have a page for each. */
const relayLabel = (r: Pick<SnapshotRelay, 'host' | 'proto'>) =>
  metaText(r.proto === 'ws' ? `ws://${r.host}` : r.host, 70)

const RELAY_TITLES: Record<RelayTab, string> = {
  '': 'nostr relay status & uptime',
  checks: 'nostr relay checks by monitor',
  info: 'nostr relay info & supported NIPs',
  audit: 'nostr relay NIP audit',
  geo: 'nostr relay location & hosting',
}

/** What was measured comes first, then the relay's own words where there is room for them. */
export function relayCopy(r: SnapshotRelay, sub: RelayTab): Copy {
  const host = relayLabel(r)
  const open = r.rtt.open === null ? '' : `, ${num(r.rtt.open)} ms to open`
  const family = metaText(r.software.family, 40)
  const country = countryOf(r)
  const runs = family ? ` running ${family}` : ''
  const about = metaText(r.description)
  const own = about ? ` ${about}` : ''
  const descriptions: Record<RelayTab, () => string> = {
    '': () => {
      const uptime = r.uptime30d == null ? '' : `, ${r.uptime30d}% uptime over 30 days`
      return `${host} is a nostr relay${runs}${country ? ` in ${country}` : ''}: ${r.state}${open}${uptime}.${own}`
    },
    checks: () =>
      `Open, read and write checks of the nostr relay ${host} from ${count(r.seenBy, 'monitor')}: ${r.state}${open}. Compare each monitor's latest report.`,
    info: () =>
      `NIP-11 information for the nostr relay ${host}${runs}: ${count(r.nips.length, 'supported NIP')}, limits, contact and policies.${own}`,
    audit: () => `Test which NIPs the nostr relay ${host} implements correctly, from your own browser.`,
    geo: () => {
      const isp = metaText(r.isp, 50).replace(/\.$/, '')
      const place = [country, isp && `hosted by ${isp}`].filter(Boolean).join(', ')
      return `Where the nostr relay ${host} is located${place ? `: ${place}` : ''}. Map, network, and latency by distance from each monitor.`
    },
  }
  return { title: `${host} · ${RELAY_TITLES[sub]}`, description: metaText(descriptions[sub]()) }
}
