// A NIP-34 repository's state event (kind 30618), read once by the build and again in the browser: the refs it
// lists, and what they add to the git data a page already shows (new release tags, a newer head). Pure: no I/O, no
// signature checks (sources/ngit-state.ts and snapshot/ngit.ts do those).
import {
  cleanName,
  countOf,
  releaseTags,
  versionHashes,
  type GitCommit,
  type GitTag,
  type SoftwareGit,
} from './software-git.ts'

export const NGIT_STATE = 30618

/** The parts of a state event the pages read. */
export interface NgitState {
  id: string
  created_at: number
  tags: string[][]
}

/** Replaceable-event order (NIP-01): the later event wins; at the same second, the lower id. */
export const supersedes = (
  a: { id: string; created_at: number },
  b: { id: string; created_at: number },
): boolean => a.created_at > b.created_at || (a.created_at === b.created_at && a.id < b.id)

const SHA = /^[0-9a-f]{40}$/

export interface NgitRefs {
  /** tag name → commit: an annotated tag's peeled entry (`refs/tags/v1^{}`) wins over its tag object */
  tags: Map<string, string>
  /** tag name → the hash the ref itself holds: the tag object of an annotated tag */
  objects: Map<string, string>
  /** the default branch's commit */
  head: string | null
}

/** The refs a state event lists. Anything malformed is left out. */
export function stateRefs(tags: readonly string[][]): NgitRefs {
  const refs = new Map<string, string>()
  for (const t of tags) if (t[0]?.startsWith('refs/') && t[1] && SHA.test(t[1])) refs.set(t[0], t[1])
  const out: NgitRefs = { tags: new Map(), objects: new Map(), head: null }
  for (const [ref, sha] of refs) {
    if (!ref.startsWith('refs/tags/')) continue
    const peeled = ref.endsWith('^{}')
    const name = peeled ? ref.slice(10, -3) : ref.slice(10)
    if (!name) continue
    if (!peeled) out.objects.set(name, sha)
    if (peeled || !refs.has(`${ref}^{}`)) out.tags.set(name, sha)
  }
  const head = tags.find((t) => t[0] === 'HEAD')?.[1]?.replace(/^ref:\s*/, '')
  out.head = (head && refs.get(head)) || null
  return out
}

/** The git data a page carries for the browser: what the views are drawn from, without the weekly counts. */
export type LiveGit = Omit<SoftwareGit, 'weeks'>

export interface CaughtUp {
  /** the page's git data with the new tags and head merged in */
  git: LiveGit
  /** the tags that are new, newest first */
  tags: GitTag[]
  /** the head is a commit the page didn't have */
  head: boolean
  /** commits whose time is only known to be about when the state was published */
  approx: ReadonlySet<string>
  /** when the state was published (unix s), never later than now */
  at: number
}

/** New tags kept: far more than one state brings, and a bound on one that lists thousands. */
const MAX_NEW = 60
/** Seconds between a new tag and a new head on another commit, when neither time is known: more than the model's slack. */
const BEFORE_HEAD = 120

/**
 * What a state event adds to the page's git data, or null when it adds nothing: an event no newer than the one the
 * page was made from, or one whose tags and head the page already has. A tag's or head's commit time comes from the
 * page when it knows the commit; otherwise it is about when the state was published. Nothing the page has is removed.
 */
export function catchUp(
  base: LiveGit,
  versions: Iterable<string>,
  state: NgitState,
  now: number,
): CaughtUp | null {
  const src = base.ngit
  if (!src) return null
  // without a state of its own, the page is as new as its reading of the repository
  if (src.state ? !supersedes(state, src.state) : state.created_at <= base.fetchedAt) return null
  const at = Math.min(state.created_at, now)
  const refs = stateRefs(state.tags)

  const times = new Map<string, number>()
  for (const c of [...Object.values(base.resolved), ...base.tags, ...base.commits, base.head])
    times.set(c.sha, c.at)
  const approx = new Set<string>()
  const timeOf = (sha: string, about: number) => {
    const known = times.get(sha)
    if (known === undefined) approx.add(sha)
    return known ?? about
  }

  // a head the page has already passed is an older state's, whatever the event's time
  const sha = refs.head
  const listed = !sha || sha === base.head.sha || base.commits.some((c) => c.sha === sha)
  const head = !listed && (times.get(sha) ?? at) >= base.head.at
  // a tag beside a new head on another commit is taken to come before it, so builds of the head count as newer
  const tagged = (c: string) => (head && c !== sha ? at - BEFORE_HEAD : at)

  const have = new Set([...base.tags.map((t) => t.name), ...(src.known ?? [])])
  const fresh = new Map<string, string>()
  for (const [raw, sha] of refs.tags) {
    const name = cleanName(raw)
    if (name && !have.has(name)) fresh.set(name, sha)
  }
  const tags = [...fresh]
    .map(([name, sha]): GitTag => ({ name, sha, at: timeOf(sha, tagged(sha)) }))
    // tags of one state often share its time: the higher version first
    .sort((a, b) => b.at - a.at || b.name.localeCompare(a.name, 'en', { numeric: true }))
    .slice(0, MAX_NEW)

  if (!tags.length && !head) return null
  const tip: GitCommit = head ? { sha, at: timeOf(sha, at), author: '', subject: '' } : base.head

  // reported versions that name a new commit, or a new annotated tag's own hash
  const named = new Map<string, { sha: string; at: number }>()
  for (const t of tags) {
    const ref = { sha: t.sha, at: t.at }
    named.set(t.sha, ref)
    for (const [raw, object] of refs.objects) if (cleanName(raw) === t.name) named.set(object, ref)
  }
  if (head) named.set(tip.sha, { sha: tip.sha, at: tip.at })
  const resolved = { ...base.resolved }
  for (const h of versionHashes(versions)) {
    if (resolved[h]) continue
    const hits = new Map([...named].filter(([full]) => full.startsWith(h)).map(([, c]) => [c.sha, c]))
    if (hits.size === 1) resolved[h] = [...hits.values()][0]!
  }

  return {
    git: {
      ...base,
      head: tip,
      commits: head ? [tip, ...base.commits] : base.commits,
      tags: [...tags, ...base.tags].sort((a, b) => b.at - a.at),
      resolved,
    },
    tags,
    head,
    approx,
    at,
  }
}

/** What is newer than the page, as a sentence: the new tags (releases first, `name`), then the head. */
export function caughtUpLine(c: CaughtUp): { items: { text: string; name: boolean }[]; verb: string } {
  const releases = new Set(releaseTags(c.git.tags).map((t) => t.name))
  const order = [
    ...c.tags.filter((t) => releases.has(t.name)),
    ...c.tags.filter((t) => !releases.has(t.name)),
  ]
  const shown = order.slice(0, order.length > 3 ? 2 : 3)
  const more = order.length - shown.length
  const items = [
    ...shown.map((t) => ({ text: t.name, name: true })),
    ...(more ? [{ text: countOf(more, 'more tag'), name: false }] : []),
    ...(c.head ? [{ text: shown.length ? 'a newer head commit' : 'A newer head commit', name: false }] : []),
  ]
  return { items, verb: `${items.length > 1 ? 'were' : 'was'} published after this page was last updated` }
}
