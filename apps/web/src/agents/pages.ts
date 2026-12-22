import type { Snapshot } from '../snapshot/schema.ts'
import { relayPath } from '../domain/relay-path.ts'
import {
  RELAY_TABS,
  monitorPath,
  operatorLabel,
  operatorPath,
  pagedRelays,
  softwarePath,
} from '../seo/routes.ts'
import { operatorRelays, operatorSummary } from '../domain/operator-view.ts'
import { familyRelays, softwareListFields } from '../domain/software-view.ts'
import * as md from './md.ts'
import { envelope } from './json.ts'
import { operatorAvatarOf, relayMediaOf } from '../data/relay-media.ts'
import { softwareGitOf } from '../data/software-git.ts'
import { gitModel, softwareGitPath } from '../domain/software-git.ts'

/** A monitor as its twins carry it: without `reports`, which only its HTML page needs (thousands of entries). */
const monitorFacts = ({ reports: _, ...m }: Snapshot['monitors'][number]) => m

export interface AgentPage {
  path: string
  title: string
  md: () => string
  json: () => unknown
}

/** Every HTML route that has md/json twins. One source of truth for twins, the sitemap and llms.txt. */
export function agentPages(snap: Snapshot, maxRelayPages: number): AgentPage[] {
  const relays = pagedRelays(snap, maxRelayPages)
  // the relays table's operator column: the operator's name, else a short npub (mockups js/core.js › opName)
  const opNames = new Map(snap.operators.map((o) => [o.pubkey, o.name]))
  const opLabel = (pk: string | null) => (pk ? operatorLabel(pk, opNames.get(pk)) : null)
  const monFreq = new Map(snap.monitors.map((m) => [m.pubkey, m.frequency]))
  const monName = new Map(snap.monitors.map((m) => [m.pubkey, m.name ?? `${m.pubkey.slice(0, 8)}…`]))
  /** the monitor that filed the newest report */
  const lastMonitor = (os: Snapshot['relays'][number]['observations']) => {
    const o = os.reduce<(typeof os)[number] | null>((a, b) => (!a || b.at > a.at ? b : a), null)
    return o ? (monName.get(o.monitor) ?? `${o.monitor.slice(0, 8)}…`) : null
  }
  const pages: AgentPage[] = [
    {
      path: '/',
      title: 'nostr.watch',
      md: () => md.homeMd(snap),
      json: () => envelope('home', '/', snap, snap.network),
    },
    {
      path: '/relays/',
      title: 'Relays',
      md: () => md.relaysMd(snap, snap.relays),
      json: () =>
        envelope(
          'relays',
          '/relays/',
          snap,
          snap.relays.map((r) => ({
            url: r.url,
            host: r.host,
            name: r.name,
            description: r.description,
            network: r.network,
            requirements: r.requirements,
            state: r.state,
            rtt: r.rtt,
            software: r.software,
            nips: r.nips,
            cc: r.cc,
            geo: r.geo,
            seenBy: r.seenBy,
            lastSeen: r.lastSeen,
            operator: opLabel(r.operator),
            uptime30d: r.uptime30d ?? null,
            uptimeDays: r.uptimeDays ?? null,
            // the extra columns (table/fields.ts): sparse, so relays without a value cost nothing
            ...(r.contact ? { contact: r.contact } : {}),
            ...(r.country ? { country: r.country } : {}),
            ...(r.isp ? { isp: r.isp } : {}),
            ...(r.asn ? { asn: r.asn } : {}),
            ...(r.rttDelta24h != null ? { rttDelta24h: r.rttDelta24h } : {}),
            reportsN: r.observations.length,
            ...(r.observations.length ? { monitor: lastMonitor(r.observations) } : {}),
            ...(r.info ? { info: r.info } : {}),
            // the build's copies of the relay's icon and banner (served paths, never the operator's URLs)
            ...relayMediaOf(r),
            // NIP-66 snapshots only: what the browser needs to re-judge freshness with the visitor's multiplier
            ...(snap.meta.mode === 'nip66' || snap.meta.source === 'fixture'
              ? {
                  reports: r.observations.flatMap((o) => {
                    const f = monFreq.get(o.monitor)
                    return f ? [[f, o.at, o.monitor.slice(0, 8)]] : []
                  }),
                }
              : {}),
          })),
        ),
    },
    {
      path: '/monitors/',
      title: 'Monitors',
      md: () => md.monitorsMd(snap),
      json: () =>
        envelope(
          'monitors',
          '/monitors/',
          snap,
          snap.monitors.map((m) => ({ ...monitorFacts(m), path: monitorPath(m) })),
        ),
    },
    {
      path: '/operators/',
      title: 'Operators',
      md: () => md.operatorsMd(snap),
      json: () =>
        envelope(
          'operators',
          '/operators/',
          snap,
          // the list's derived columns (online, software mix, countries, hosting), so the island's rows match
          snap.operators.map(({ picture, ...o }) => ({
            ...o,
            // the build's copy of the profile picture (a served path, never the operator's URL)
            avatar: operatorAvatarOf({ picture }),
            path: operatorPath(o),
            ...operatorSummary(operatorRelays(snap.relays, o.relays)),
          })),
        ),
    },
    {
      path: '/sources/',
      title: 'Sources',
      md: () =>
        `# Sources\n\nSnapshot source: ${snap.meta.source}. NIP-66 relays: ${snap.meta.sources.relays.join(', ')}.\n`,
      json: () => envelope('sources', '/sources/', snap, snap.meta.sources),
    },
    {
      path: '/about/',
      title: 'About',
      md: () =>
        '# About\n\nnostr.watch monitors nostr relays using NIP-66 reports. Every page has index.md and data.json twins. Start at /llms.txt.\n',
      json: () => envelope('about', '/about/', snap, { llms: '/llms.txt' }),
    },
    {
      path: '/software/',
      title: 'Software',
      md: () => md.softwareListMd(snap),
      json: () =>
        envelope(
          'software',
          '/software/',
          snap,
          // the list's derived columns (online, operators, most deployed, spread), so the island's rows match
          snap.software.map((s) => ({
            ...s,
            path: softwarePath(s),
            ...softwareListFields(familyRelays(snap.relays, s.family)),
          })),
        ),
    },
  ]
  for (const r of relays)
    for (const t of RELAY_TABS) {
      const path = relayPath(r.url, t.sub)!
      pages.push({
        path,
        title: `${r.url} ${t.label}`,
        md: () => md.relayMd(r, snap, t.sub),
        json: () => envelope(`relay${t.sub ? `.${t.sub}` : ''}`, path, snap, r),
      })
    }
  for (const m of snap.monitors) {
    const path = monitorPath(m)
    pages.push({
      path,
      title: `Monitor ${m.name ?? m.pubkey}`,
      md: () => md.monitorMd(m, snap),
      json: () => envelope('monitor', path, snap, monitorFacts(m)),
    })
  }
  for (const o of snap.operators) {
    const path = operatorPath(o)
    pages.push({
      path,
      title: `Operator ${o.name ?? o.pubkey}`,
      md: () => md.operatorMd(o, snap),
      json: () => envelope('operator', path, snap, o),
    })
  }
  for (const s of snap.software) {
    const path = softwarePath(s)
    pages.push({
      path,
      title: `Software ${s.family}`,
      md: () => md.softwareMd(s, snap),
      json: () => envelope('software.family', path, snap, s),
    })
    // the releases & commits page, for a family whose repository the build could read
    const git = softwareGitOf(s.family)
    if (git && !pages.some((p) => p.path === softwareGitPath(path))) {
      const gpath = softwareGitPath(path)
      pages.push({
        path: gpath,
        title: `Software ${s.family} releases & commits`,
        md: () => md.softwareGitMd(s, git, gitModel(s.versions, git), snap),
        json: () => {
          const { traces: _, ...model } = gitModel(s.versions, git)
          return envelope('software.git', gpath, snap, { family: s.family, git, model })
        },
      })
    }
  }
  return pages
}
