// Software git views: a family's releases and commits (read from its repository by scripts/software-git.ts) set
// beside the versions its relays report. Each reported version is traced to the repo: an exact release tag, a
// build of a commit (git describe, Go pseudo-version, a bare hash), or nothing the repo knows. Pure: no I/O.

import { num, text } from './format.ts'

/** A commit as the views use it: full hash, commit time (unix s). */
export interface GitCommitRef {
  sha: string
  at: number
}
export interface GitTag extends GitCommitRef {
  name: string
}
export interface GitCommit extends GitCommitRef {
  author: string
  subject: string
}
/** A repository that lives on nostr (NIP-34): what a browser needs to read its newest state. */
export interface NgitSource {
  /** the maintainer whose state counts */
  pubkey: string
  identifier: string
  /** the relays that carry it, from its announcement and its address */
  relays: string[]
  /** the state event this git data was made from; absent when the relays had none */
  state?: { id: string; created_at: number }
  /** names of tags the repository had that `tags` leaves out, so they are never taken for new ones */
  known?: string[]
}
/** What the build read from one family's repository. */
export interface SoftwareGit {
  /** the repository's web address (https) */
  repo: string
  /** when the repository was read (unix s) */
  fetchedAt: number
  head: GitCommit
  /** commits reachable from the default branch */
  commitCount: number
  /** release tags, newest first (by commit time) */
  tags: GitTag[]
  /** the default branch's latest commits, newest first */
  commits: GitCommit[]
  /** commits per week for the 52 weeks up to fetchedAt, oldest first */
  weeks: number[]
  /** short hashes the reported versions name → the commit they resolve to; absent when the repo lacks them */
  resolved: Record<string, GitCommitRef>
  /** only for a repository on nostr */
  ngit?: NgitSource
}

/** What the model and the timeline are computed from. */
export type GitFacts = Pick<SoftwareGit, 'fetchedAt' | 'tags' | 'resolved'> & { head: GitCommitRef }

/** Untrusted one-line text: no control characters, trimmed, at most `n` characters. */
export const clip = (s: string, n: number): string =>
  s
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, n)
/** Characters kept of a tag name. */
export const TAG_NAME_MAX = 80
/** A tag's name as the git data keeps it. */
export const cleanName = (s: string): string => clip(s, TAG_NAME_MAX)

/** What a version string names: a tag-like version, a commit hash, or both (git describe). */
export interface VersionRef {
  /** the version with any +dirty / .dirty mark removed */
  clean: string
  dirty: boolean
  /** the tag a git-describe string counts from */
  tag: string | null
  /** commits after that tag (git describe) */
  ahead: number | null
  /** an abbreviated or full commit hash, lowercase */
  hash: string | null
}

const DIRTY = /[+.-]dirty$/i
const DESCRIBE =
  /(?:^|[^\w.])v?(\d[\w.]*?(?:-(?:alpha|beta|rc|pre)[\w.]*)?)-(\d+)-g([0-9a-f]{7,40})(?![0-9a-z])/i
const PSEUDO = /-(?:\d+\.)?\d{14}-([0-9a-f]{12})(?![0-9a-z])/i
// a hex run with at least one letter, so plain numbers (0.7.0, 20260711) never pass for a hash
const HASH = /(?:^|[^0-9a-z])g?([0-9a-f]*[a-f][0-9a-f]*)(?![0-9a-z])/gi
const PRE = /[-.](?:alpha|beta|rc|pre|dev|snapshot)/i
const NOT_A_VERSION = /^(?:unknown|n\/a|none|null|-|\(devel\)|devel|dev|main|master|latest|undefined|)$/i

/** What a reported version names. Never throws; an unparseable string names nothing. */
export function versionRef(version: string): VersionRef {
  const raw = version.trim()
  const dirty = DIRTY.test(raw)
  const clean = raw.replace(DIRTY, '')
  const d = DESCRIBE.exec(clean)
  if (d) return { clean, dirty, tag: d[1]!, ahead: Number(d[2]), hash: d[3]!.toLowerCase() }
  const p = PSEUDO.exec(clean)
  if (p) return { clean, dirty, tag: null, ahead: null, hash: p[1]!.toLowerCase() }
  let hash: string | null = null
  for (const m of clean.matchAll(HASH))
    if (m[1]!.length >= 7 && m[1]!.length <= 40) hash = m[1]!.toLowerCase()
  return { clean, dirty, tag: null, ahead: null, hash }
}

/** Every short hash the versions name, for the build to resolve against the repo. */
export const versionHashes = (versions: Iterable<string>): string[] => [
  ...new Set([...versions].flatMap((v) => versionRef(v).hash ?? [])),
]

/** A tag's comparable name: no package prefix ("nostream@3.19.0"), no leading "v", lowercase. */
const tagKey = (s: string) =>
  s
    .trim()
    .replace(/^[^@\s]+@(?=v?\d)/, '')
    .replace(/^v(?=\d)/i, '')
    .toLowerCase()
/** A pre-release tag (alpha, beta, rc…) is not a release. */
export const isPrerelease = (name: string) => PRE.test(name)

export type TraceKind = 'release' | 'commit' | 'untraced' | 'unreported'
export interface Trace {
  version: string
  relays: number
  kind: TraceKind
  /** the release tag (kind release), or the tag a describe string counts from */
  tag: string | null
  sha: string | null
  at: number | null
  dirty: boolean
}

/**
 * Traces one reported version to the repo. A tag name (with or without "v", optionally after the family name) is a
 * release; a hash the repo resolves is a commit build; a version-like string or hash the repo doesn't know is
 * untraced (a fork, a local build); an empty or placeholder string is unreported.
 */
export function traceVersion(version: string, relays: number, git: GitFacts): Trace {
  const ref = versionRef(version)
  const base = { version, relays, dirty: ref.dirty }
  const tags = new Map(git.tags.map((t) => [tagKey(t.name), t]))
  // "1.1.3", "v1.1.3", "strfry 1.1.3": the last word may be the tag
  const words = ref.clean.split(/\s+/)
  const tag = tags.get(tagKey(ref.clean)) ?? tags.get(tagKey(words[words.length - 1] ?? ''))
  if (tag) return { ...base, kind: 'release', tag: tag.name, sha: tag.sha, at: tag.at }
  if (ref.hash) {
    const c = git.resolved[ref.hash]
    if (c) return { ...base, kind: 'commit', tag: ref.tag, sha: c.sha, at: c.at }
    return { ...base, kind: 'untraced', tag: ref.tag, sha: null, at: null }
  }
  return {
    ...base,
    kind: NOT_A_VERSION.test(ref.clean) ? 'unreported' : 'untraced',
    tag: null,
    sha: null,
    at: null,
  }
}

/** How far a deployment is from the newest release. */
export type Lag = 'ahead' | 'latest' | 'behind1' | 'behind2' | 'behind3' | 'untraced' | 'unreported'
export const LAGS: readonly { key: Lag; label: string }[] = [
  { key: 'ahead', label: 'newer than the latest release' },
  { key: 'latest', label: 'on the latest release' },
  { key: 'behind1', label: '1 release behind' },
  { key: 'behind2', label: '2 releases behind' },
  { key: 'behind3', label: '3+ releases behind' },
  { key: 'untraced', label: 'not found in the repo' },
  { key: 'unreported', label: 'no version reported' },
]

/** A commit some relays run, with the versions that name it. */
export interface Build extends GitCommitRef {
  relays: number
  release: string | null
  versions: string[]
}
export interface ReleaseRow extends GitTag {
  /** relays on exactly this release */
  exact: number
  /** relays on commits made after it and up to the next release */
  after: number
}
export interface GitModel {
  total: number
  releases: GitTag[]
  prereleases: number
  latest: GitTag | null
  traces: Trace[]
  lag: Record<Lag, number>
  /** relays traced to a release or a commit */
  traced: number
  builds: Build[]
  rows: ReleaseRow[]
  /** median days between a traced deployment's commit and head; null when nothing is traced */
  medianAge: number | null
  ages: { label: string; relays: number }[]
  /** full hash → relays running exactly that commit */
  deployed: Record<string, number>
  /** untraced versions, most relays first */
  untraced: Trace[]
}

const DAY = 86400
// a tag's commit and a build of that same commit share a time; slack keeps them on the same side
const SLACK = 60
export const AGE_BUCKETS: readonly [number, number, string][] = [
  [0, 30, '< 1 mo'],
  [30, 90, '1–3 mo'],
  [90, 180, '3–6 mo'],
  [180, 365, '6–12 mo'],
  [365, 730, '1–2 y'],
  [730, Infinity, '2 y+'],
]

const VERSIONED = /^v?\d/i
/**
 * A repo's releases: its tags that aren't pre-releases, newest first. When most of them are plain versions
 * ("1.2.0", "v3.3.0"), tags of other components in the same repo ("grasp-audit-v0.3.0") are left out.
 */
export function releaseTags(tags: readonly GitTag[]): GitTag[] {
  const stable = tags.filter((t) => !isPrerelease(t.name))
  const versioned = stable.filter((t) => VERSIONED.test(t.name))
  return (versioned.length >= stable.length * 0.6 ? versioned : stable).slice().sort((a, b) => b.at - a.at)
}

/** The family's deployments against its repo: what runs, how current it is, and where it sits on the timeline. */
export function gitModel(versions: Record<string, number>, git: GitFacts): GitModel {
  const releases = releaseTags(git.tags)
  const latest = releases[0] ?? null
  const traces = Object.entries(versions)
    .map(([v, n]) => traceVersion(v, n, git))
    .sort((a, b) => b.relays - a.relays)
  const total = traces.reduce((s, t) => s + t.relays, 0)
  const lag = Object.fromEntries(LAGS.map((l) => [l.key, 0])) as Record<Lag, number>
  const newerReleases = (at: number) => releases.filter((r) => r.at > at + SLACK).length
  for (const t of traces) {
    if (t.kind === 'unreported' || t.kind === 'untraced') lag[t.kind] += t.relays
    else if (!latest || t.at === null) lag.untraced += t.relays
    else if (t.kind === 'commit' && t.at > latest.at + SLACK) lag.ahead += t.relays
    else {
      // a release counts its own position; a commit build counts the releases made after it
      const idx =
        t.kind === 'release' && !isPrerelease(t.tag ?? '')
          ? releases.findIndex((r) => r.name === t.tag)
          : newerReleases(t.at)
      lag[idx <= 0 ? 'latest' : idx === 1 ? 'behind1' : idx === 2 ? 'behind2' : 'behind3'] += t.relays
    }
  }
  const located = traces.filter((t) => t.sha && t.at !== null)
  const byCommit = new Map<string, Build>()
  for (const t of located) {
    const b = byCommit.get(t.sha!) ?? { sha: t.sha!, at: t.at!, relays: 0, release: null, versions: [] }
    b.relays += t.relays
    b.versions.push(t.version)
    if (t.kind === 'release') b.release = t.tag
    byCommit.set(t.sha!, b)
  }
  const builds = [...byCommit.values()].sort((a, b) => a.at - b.at)
  const rows = releases.map((r, i): ReleaseRow => {
    const next = releases[i - 1]
    let exact = 0
    let after = 0
    for (const t of located) {
      if (t.kind === 'release' && t.tag === r.name) exact += t.relays
      else if (t.kind === 'commit' && t.at! > r.at + SLACK && (!next || t.at! <= next.at + SLACK))
        after += t.relays
    }
    return { ...r, exact, after }
  })
  const ageOf = (t: Trace) => Math.max(0, (git.head.at - t.at!) / DAY)
  const sortedAges = located.flatMap((t) => Array<number>(t.relays).fill(ageOf(t))).sort((a, b) => a - b)
  return {
    total,
    releases,
    prereleases: git.tags.length - releases.length,
    latest,
    traces,
    lag,
    traced: located.reduce((s, t) => s + t.relays, 0),
    builds,
    rows,
    medianAge: sortedAges.length ? Math.round(sortedAges[sortedAges.length >> 1]!) : null,
    ages: AGE_BUCKETS.map(([lo, hi, label]) => ({
      label,
      relays: located.filter((t) => ageOf(t) >= lo && ageOf(t) < hi).reduce((s, t) => s + t.relays, 0),
    })),
    deployed: Object.fromEntries(builds.map((b) => [b.sha, b.relays])),
    untraced: traces.filter((t) => t.kind === 'untraced'),
  }
}

/** The rows the releases & commits page shows of each list. */
export const GIT_ROWS = { releases: 15, untraced: 10, commits: 15, summaryCommits: 6 } as const

export interface GitVital {
  key: 'latest' | 'on' | 'ahead' | 'median' | 'traced'
  label: string
  value: string
  unit: string
  /** shown as an age instead of the unit */
  at?: number
}
/** A part of the family's relays in percent; `none` when it has no relays. */
export const pctOf = (m: GitModel, n: number, none = '—'): string =>
  m.total ? ((n / m.total) * 100).toFixed(1) : none

/** The releases & commits page's five figures. */
export const gitVitals = (m: GitModel): GitVital[] => [
  {
    key: 'latest',
    label: 'latest release',
    value: m.latest ? text(m.latest.name, 24) : '—',
    unit: m.latest ? '' : 'no release tags',
    ...(m.latest ? { at: m.latest.at } : {}),
  },
  { key: 'on', label: 'on the latest', value: pctOf(m, m.lag.latest), unit: '%' },
  { key: 'ahead', label: 'newer than it', value: pctOf(m, m.lag.ahead), unit: '%' },
  {
    key: 'median',
    label: 'median deployment',
    value: m.medianAge === null ? '—' : num(m.medianAge),
    unit: 'days behind head',
  },
  { key: 'traced', label: 'traced to the repo', value: pctOf(m, m.traced), unit: '%' },
]

/** The summary's line under the latest release: who runs it, who is ahead of it, and how old deployments are. */
export const latestLine = (m: GitModel): string =>
  [
    `${relaysN(m.lag.latest)} (${pctOf(m, m.lag.latest, '0.0')}%) run it`,
    ...(m.lag.ahead > 0 ? [`${relaysN(m.lag.ahead)} run a newer commit`] : []),
    ...(m.medianAge !== null ? [`the median deployment is ${num(m.medianAge)} days behind head`] : []),
  ].join(' · ')

/** "24 releases · 2 pre-releases" */
export const releasesLine = (m: GitModel): string =>
  `${countOf(m.releases.length, 'release')}${m.prereleases ? ` · ${countOf(m.prereleases, 'pre-release')}` : ''}`

/** The lag bar's parts: the positions some relays are in, with their share. */
export const lagParts = (m: GitModel): { key: Lag; label: string; n: number; pct: number }[] =>
  LAGS.filter((l) => m.lag[l.key] > 0).map((l) => ({
    ...l,
    n: m.lag[l.key],
    pct: (m.lag[l.key] / (m.total || 1)) * 100,
  }))

/** Where the summary's timeline starts: about 13 months before the repository was read. */
export const summarySince = (git: Pick<SoftwareGit, 'fetchedAt'>): number => git.fetchedAt - 400 * DAY

/** The forge's page for a commit or a tag, for the hosts whose URL shapes are known; null elsewhere. */
export function forgeLink(repo: string, kind: 'commit' | 'tag' | 'commits', ref = ''): string | null {
  let u: URL
  try {
    u = new URL(repo)
  } catch {
    return null
  }
  if (u.protocol !== 'https:') return null
  const base = repo.replace(/\/+$/, '')
  const r = encodeURIComponent(ref)
  const host = u.hostname.toLowerCase()
  if (host === 'github.com' || host === 'codeberg.org' || /^(gitea|forgejo)\./.test(host))
    return kind === 'commit'
      ? `${base}/commit/${r}`
      : kind === 'tag'
        ? `${base}/releases/tag/${r}`
        : `${base}/commits`
  if (host === 'gitlab.com' || /^gitlab\./.test(host))
    return kind === 'commit'
      ? `${base}/-/commit/${r}`
      : kind === 'tag'
        ? `${base}/-/tags/${r}`
        : `${base}/-/commits`
  if (host === 'git.sr.ht')
    return kind === 'commit' ? `${base}/commit/${r}` : kind === 'tag' ? `${base}/refs/${r}` : `${base}/log`
  return null
}

/** The https clone and web addresses of a reported software URL, or null when it isn't a plausible git repo. */
export function repoAddress(url: string | null | undefined): { clone: string; web: string } | null {
  if (!url) return null
  const s = url.trim().replace(/^git\+/, '')
  let u: URL
  try {
    u = new URL(s)
  } catch {
    return null
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port || u.search || u.hash) return null
  const parts = u.pathname.split('/').filter(Boolean)
  // a repo lives at least one path segment down (owner/repo, ~user/repo, group/sub/repo)
  if (parts.length < 2 || parts.some((p) => p === '.' || p === '..')) return null
  const host = u.hostname.toLowerCase()
  // forges whose repo is exactly two segments: drop trailing /tree/…, /blob/…, /-/…
  const twoSeg = ['github.com', 'codeberg.org', 'git.sr.ht']
  const dash = parts.indexOf('-')
  const path = (twoSeg.includes(host) ? parts.slice(0, 2) : dash > 0 ? parts.slice(0, dash) : parts)
    .join('/')
    .replace(/\.git$/, '')
  if (!/^[\w.~@%+-]+(?:\/[\w.~@%+-]+)+$/.test(path)) return null
  const web = `https://${host}/${path}`
  return { clone: host === 'git.sr.ht' ? web : `${web}.git`, web }
}

const DAY_S = 86400

/** A commit or release date as YYYY-MM-DD (utc). */
export const gitDate = (at: number): string => new Date(at * 1000).toISOString().slice(0, 10)

/** "1 commit", "590 commits": a count and its noun, singular for one */
export const countOf = (n: number, noun: string): string =>
  `${n.toLocaleString('en')} ${noun}${n === 1 ? '' : 's'}`

/** "1 relay", "12 relays" */
export const relaysN = (n: number): string => countOf(n, 'relay')

/** Where a family's releases and commits page lives. */
export const softwareGitPath = (familyPath: string): string => `${familyPath}git/`

export interface TimelineMark {
  x: number
  y: number
  relays: number
  release: string | null
  at: number
  sha: string
  versions: string[]
}
export interface TimelineTick {
  x: number
  name: string
  at: number
  /** label row (0 or 1); null when the label would collide and is left to the tooltip */
  row: 0 | 1 | null
}
export interface Timeline {
  w: number
  h: number
  base: number
  top: number
  left: number
  max: number
  marks: TimelineMark[]
  ticks: TimelineTick[]
  years: { x: number; year: number }[]
  head: number
}

/**
 * The release timeline's geometry: releases as ticks along time, each deployed commit as a stem at its commit time
 * whose height (square root, so a few large builds don't flatten the rest) is its relays. `since` crops the start.
 */
export function timeline(
  m: GitModel,
  git: GitFacts,
  { w, h, since, labels = true }: { w: number; h: number; since?: number; labels?: boolean },
): Timeline {
  const left = 34
  const right = 10
  const top = 14
  const base = h - (labels ? 44 : 18)
  const all = [...m.releases.map((r) => r.at), ...m.builds.map((b) => b.at), git.head.at]
  const t0 = since ?? Math.min(...all) - 30 * DAY_S
  const t1 = Math.max(git.fetchedAt, git.head.at) + 10 * DAY_S
  const x = (t: number) => left + ((t - t0) / Math.max(1, t1 - t0)) * (w - left - right)
  const builds = m.builds.filter((b) => b.at >= t0)
  const max = Math.max(1, ...builds.map((b) => b.relays))
  const marks = builds
    .map((b) => ({
      x: x(b.at),
      y: base - Math.sqrt(b.relays / max) * (base - top),
      relays: b.relays,
      release: b.release,
      at: b.at,
      sha: b.sha,
      versions: b.versions,
    }))
    // the tallest first, so smaller stems draw over them and stay visible
    .sort((a, b) => b.relays - a.relays)
  const placed: [number, number][][] = [[], []]
  const ticks = m.releases
    .filter((r) => r.at >= t0)
    .map((r): TimelineTick => {
      const X = x(r.at)
      const half = (r.name.length * 6.6 + 8) / 2
      const row = labels
        ? ([0, 1] as const).find((i) => placed[i]!.every(([a, b]) => X + half < a || X - half > b))
        : undefined
      if (row !== undefined) placed[row]!.push([X - half, X + half])
      return { x: X, name: r.name, at: r.at, row: row ?? null }
    })
  const years: { x: number; year: number }[] = []
  for (let y = new Date(t0 * 1000).getUTCFullYear() + 1; Date.UTC(y, 0, 1) / 1000 < t1; y++)
    years.push({ x: x(Date.UTC(y, 0, 1) / 1000), year: y })
  return { w, h, base, top, left, max, marks, ticks, years, head: x(git.head.at) }
}
