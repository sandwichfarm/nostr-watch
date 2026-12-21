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
  updates: 'nostr relay software, NIP and key updates',
}

/** A relay's NIP-11 name when it says more than its host: not empty, not the host, not a software placeholder. */
export function relayName(r: Pick<SnapshotRelay, 'name' | 'host'>): string | null {
  const n = metaText(r.name, 80)
  const low = n.toLowerCase()
  if (!n || low === r.host.toLowerCase() || /^unnamed\b/.test(low) || low === 'relay') return null
  return n
}

/**
 * A relay page's title and description. The overview leads with the relay's own words: its NIP-11 name in the
 * title, its description (else a summary written from what was measured, `blurb`) first in the description, the host
 * always named so relays that share boilerplate text stay distinct. Then what was measured, as room allows.
 */
export function relayCopy(r: SnapshotRelay, sub: RelayTab, opts: { blurb?: string | null } = {}): Copy {
  const host = relayLabel(r)
  const name = relayName(r)
  const open = r.rtt.open === null ? '' : `, ${num(r.rtt.open)} ms to open`
  const family = metaText(r.software.family, 40)
  const country = countryOf(r)
  const runs = family ? ` running ${family}` : ''
  const about = metaText(r.description)
  const own = about ? ` ${about}` : ''
  const descriptions: Record<RelayTab, () => string> = {
    '': () => {
      const uptime = r.uptime30d == null ? '' : `, ${r.uptime30d}% uptime over 30 days`
      const facts = `nostr relay${runs}${country ? ` in ${country}` : ''}: ${r.state}${open}${uptime}.`
      const who = name ? `${metaText(name, 40)} (${host})` : host
      if (about) return `${who}: ${metaText(about, 110).replace(/[.!…]?$/, '.')} A ${facts}`
      const blurb = metaText(opts.blurb, 150)
      if (blurb) return blurb
      return `${who} is a ${facts}`
    },
    checks: () =>
      `Open, read and write checks of the nostr relay ${host} from ${count(r.seenBy, 'monitor')}: ${r.state}${open}. Compare each monitor's latest report.`,
    info: () =>
      `NIP-11 information for the nostr relay ${host}${runs}: ${count(r.nips.length, 'supported NIP')}, limits, contact and policies.${own}`,
    audit: () => `Test which NIPs the nostr relay ${host} implements correctly, from your own browser.`,
    updates: () =>
      `What changed on the nostr relay ${host} over time, as NIP-66 monitors saw it: software and version updates, supported NIPs, keys and name.`,
    geo: () => {
      const isp = metaText(r.isp, 50).replace(/\.$/, '')
      const place = [country, isp && `hosted by ${isp}`].filter(Boolean).join(', ')
      return `Where the nostr relay ${host} is located${place ? `: ${place}` : ''}. Map, network, and latency by distance from each monitor.`
    },
  }
  const titled = sub === '' && name ? `${metaText(name, 40)} (${host})` : host
  return { title: `${titled} · ${RELAY_TITLES[sub]}`, description: metaText(descriptions[sub]()) }
}
