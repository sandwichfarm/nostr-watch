import type {
  Snapshot,
  SnapshotMonitor,
  SnapshotOperator,
  SnapshotRelay,
  SnapshotSoftware,
} from '../snapshot/schema.ts'
import { monitorPath, operatorPath, softwarePath } from '../seo/routes.ts'
import { relayPath } from '../domain/relay-path.ts'
import { relaysSeenBy } from '../domain/monitor-view.ts'
import { LAGS, gitDate, type GitModel, type SoftwareGit } from '../domain/software-git.ts'

/** Markdown-escape untrusted text (relay-provided names, descriptions) and clamp it to one line. */
export function mdText(v: unknown, max = 300): string {
  if (typeof v !== 'string' || !v) return ''
  const one = v
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
  return one.replace(/([\\`*_{}[\]()<>#+!|~-])/g, '\\$1')
}
const ms = (v: number | null) => (v == null ? '—' : `${v} ms`)
const when = (t: number) => new Date(t * 1000).toISOString()
const header = (title: string, snap: Snapshot) =>
  `# ${title}\n\nData from NIP-66 monitors, snapshot ${when(snap.meta.snapshotAt)}. Live values may differ; the HTML page updates in the browser.\n`

export function relayMd(r: SnapshotRelay, snap: Snapshot, sub = ''): string {
  const lines = [
    header(`Relay ${r.url}${sub ? ` · ${sub}` : ''}`, snap),
    `- url: ${r.url}`,
    `- state: ${r.state}`,
    `- name: ${mdText(r.name) || '—'}`,
    `- software: ${mdText(r.software.family) || '—'} ${mdText(r.software.version)}`.trimEnd(),
    `- rtt: open ${ms(r.rtt.open)}, read ${ms(r.rtt.read)}, write ${ms(r.rtt.write)}`,
    `- nips: ${r.nips.join(', ') || '—'}`,
    `- country: ${mdText(r.country) || '—'}`,
    `- seen by: ${r.seenBy} monitors, last seen ${when(r.lastSeen)}`,
  ]
  if (r.description) lines.push('', mdText(r.description, 1000))
  if (sub === 'checks' && r.observations.length) {
    lines.push('', '| monitor | open | read | write | at |', '|---|---|---|---|---|')
    for (const o of r.observations)
      lines.push(
        `| ${o.monitor.slice(0, 12)} | ${ms(o.open)} | ${ms(o.read)} | ${ms(o.write)} | ${when(o.at)} |`,
      )
  }
  if (sub === 'updates') {
    const mine = (snap.changes ?? []).filter((c) => c.url === r.url)
    lines.push('', 'Updates monitors reported in the last 24 hours (the HTML page lists every update):')
    if (!mine.length) lines.push('', 'none')
    else {
      lines.push('', '| field | change | at |', '|---|---|---|')
      for (const c of mine) {
        const nips = [...(c.added ?? []).map((n) => `+${n}`), ...(c.removed ?? []).map((n) => `−${n}`)]
        const change =
          c.field === 'nips'
            ? nips.join(' ') || 'changed'
            : `${mdText(c.from ?? '') || '—'} → ${mdText(c.to ?? '') || '—'}`
        lines.push(`| ${c.field} | ${change} | ${when(c.at)} |`)
      }
    }
  }
  return `${lines.join('\n')}\n`
}

export function relaysMd(snap: Snapshot, relays: SnapshotRelay[]): string {
  const rows = relays.map(
    (r) =>
      `| [${r.url}](${relayPath(r.url)}) | ${r.state} | ${ms(r.rtt.open)} | ${mdText(r.software.family) || '—'} | ${r.nips.length} | ${r.cc ?? '—'} |`,
  )
  return `${header('Relays', snap)}\n${snap.network.online} online of ${snap.network.relays} observed.\n\n| relay | state | open | software | nips | cc |\n|---|---|---|---|---|---|\n${rows.join('\n')}\n`
}

export function monitorsMd(snap: Snapshot): string {
  const rows = snap.monitors.map(
    (m) =>
      `| [${mdText(m.name) || m.pubkey.slice(0, 12)}](${monitorPath(m)}) | ${m.frequency}s | ${relaysSeenBy(m) ?? '—'} |`,
  )
  return `${header('Monitors', snap)}\n| monitor | frequency | relays seen |\n|---|---|---|\n${rows.join('\n')}\n`
}
export const monitorMd = (m: SnapshotMonitor, snap: Snapshot) =>
  `${header(`Monitor ${mdText(m.name) || m.pubkey}`, snap)}\n- pubkey: ${m.pubkey}\n- frequency: ${m.frequency}s\n- checks: ${m.checks.join(', ')}\n- relays seen: ${relaysSeenBy(m) ?? '—'}\n`

export function operatorsMd(snap: Snapshot): string {
  const rows = snap.operators.map(
    (o) => `| [${mdText(o.name) || o.pubkey.slice(0, 12)}](${operatorPath(o)}) | ${o.relays.length} |`,
  )
  return `${header('Operators', snap)}\n| operator | relays |\n|---|---|\n${rows.join('\n')}\n`
}
export const operatorMd = (o: SnapshotOperator, snap: Snapshot) =>
  `${header(`Operator ${mdText(o.name) || o.pubkey}`, snap)}\n- pubkey: ${o.pubkey}\n\n${o.relays.map((u) => `- ${u}`).join('\n')}\n`

export function softwareListMd(snap: Snapshot): string {
  const rows = snap.software.map((s) => `| [${mdText(s.family)}](${softwarePath(s)}) | ${s.relays} |`)
  return `${header('Software', snap)}\n| software | relays |\n|---|---|\n${rows.join('\n')}\n`
}
export const softwareMd = (s: SnapshotSoftware, snap: Snapshot) =>
  `${header(`Software ${mdText(s.family)}`, snap)}\n- relays: ${s.relays}\n- repository: ${s.url ?? '—'}\n\n${Object.entries(
    s.versions,
  )
    .map(([v, n]) => `- ${mdText(v)}: ${n}`)
    .join('\n')}\n`

/** A family's releases and commits page: the repo, how current the deployments are, releases, latest commits. */
export function softwareGitMd(s: SnapshotSoftware, git: SoftwareGit, m: GitModel, snap: Snapshot): string {
  const pct = (n: number) => (m.total ? `${((n / m.total) * 100).toFixed(1)}%` : '—')
  return [
    header(`Software ${mdText(s.family)} · releases & commits`, snap),
    `- repository: ${git.repo}`,
    `- read: ${when(git.fetchedAt)}`,
    `- commits: ${git.commitCount}`,
    `- latest release: ${m.latest ? `${mdText(m.latest.name)} (${gitDate(m.latest.at)})` : '—'}`,
    `- traced to the repo: ${m.traced} of ${m.total} relays`,
    '',
    '## How current the deployments are',
    '',
    ...LAGS.map((l) => `- ${l.label}: ${m.lag[l.key]} (${pct(m.lag[l.key])})`),
    '',
    '## Releases',
    '',
    '| release | date | commit | on release | builds after |',
    '| --- | --- | --- | --- | --- |',
    ...m.rows.map(
      (r) => `| ${mdText(r.name, 80)} | ${gitDate(r.at)} | ${r.sha.slice(0, 7)} | ${r.exact} | ${r.after} |`,
    ),
    '',
    '## Recent commits',
    '',
    ...git.commits.map(
      (c) =>
        `- ${c.sha.slice(0, 7)} ${gitDate(c.at)} ${mdText(c.subject, 160)}${m.deployed[c.sha] ? ` (${m.deployed[c.sha]} relays)` : ''}`,
    ),
    '',
  ].join('\n')
}

export const homeMd = (snap: Snapshot) =>
  `${header('nostr.watch', snap)}\n- relays observed: ${snap.network.relays}\n- online: ${snap.network.online}\n- monitors: ${snap.network.monitors}\n- operators: ${snap.network.operators}\n- software families: ${snap.network.software}\n\nSee /relays/, /monitors/, /operators/, /software/ and /llms.txt.\n`
