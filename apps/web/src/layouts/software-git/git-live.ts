// Catches a software page up with its repository, for repositories that live on nostr (NIP-34): the page carries the
// git data it was drawn from (GitFresh.astro); this module, loaded at idle, reads the repository's newest state once
// from the relays that carry it, and when that lists release tags or a head the page doesn't have, redraws the
// source views with them merged in and says so. What a state brings is marked `new`, and a time that is only about
// right reads ≈. When nothing is newer, or no relay answers, the page is left untouched.
//
// The draw functions make the same markup as the Astro views beside this file; tests/dist/software-git.test.ts
// redraws the built pages and compares.
import { getRuntime, type Runtime } from '../../runtime/store.ts'
import { liveRelaysOf } from '../../sources/browser-config.ts'
import { readNgitState } from '../../sources/ngit-state.ts'
import {
  catchUp,
  caughtUpLine,
  type CaughtUp,
  type LiveGit,
  type NgitState,
} from '../../domain/ngit-state.ts'
import {
  GIT_ROWS,
  countOf,
  gitDate,
  gitModel,
  gitVitals,
  lagParts,
  latestLine,
  relaysN,
  releasesLine,
  timeline,
  type GitModel,
  type Timeline,
} from '../../domain/software-git.ts'
import { fmtN } from '../../domain/monitor-view.ts'
import { text } from '../../domain/format.ts'
import { applyDisplay } from '../../prefs/display.ts'
import { prefs } from '../../prefs/index.ts'
import { TEST_OVERRIDES, testRelayOverride } from '../../islands/relay/test-overrides.ts'

const SVG = 'http://www.w3.org/2000/svg'
type Kid = Node | string | false | null | undefined
type Attrs = Record<string, string | number | false | null | undefined>
const make =
  (ns: string | null) =>
  (tag: string, attrs: Attrs = {}, ...kids: Kid[]): Element => {
    const el = ns ? document.createElementNS(ns, tag) : document.createElement(tag)
    for (const [k, v] of Object.entries(attrs))
      if (v !== false && v !== null && v !== undefined) el.setAttribute(k, String(v))
    el.append(...kids.filter((k): k is Node | string => !!k))
    return el
  }
const h = make(null)
const s = make(SVG)

const NEW_TITLE = 'published after this page was last updated'
const badge = () => h('span', { class: 'badge ok git-new', title: NEW_TITLE }, 'new')
const about = (at: number, approx: boolean) => `${approx ? '≈ ' : ''}${gitDate(at)}`

/** What is new, for the draw functions; empty for a page with nothing to add. */
export interface Fresh {
  tags: ReadonlySet<string>
  /** commits whose time is only about right */
  approx: ReadonlySet<string>
  /** the new head commit */
  head: string | null
}
const NOTHING: Fresh = { tags: new Set(), approx: new Set(), head: null }

function ageOf(at: number, approx: boolean, cls?: string, hook?: string): Element {
  const date = gitDate(at)
  return h(
    'time',
    {
      class: cls,
      datetime: new Date(at * 1000).toISOString(),
      'data-ago': '',
      'data-git': hook,
      'data-approx': approx && '',
      title: about(at, approx),
    },
    date,
  )
}

function drawTimeline(
  svg: Element,
  t: Timeline,
  f: Fresh,
  headApprox: boolean,
  approxTags: Set<string>,
): void {
  svg.replaceChildren(
    ...t.years.map((y) =>
      s(
        'g',
        { class: 'year' },
        s('line', { x1: y.x, x2: y.x, y1: t.top, y2: t.base }),
        s('text', { x: y.x + 3, y: t.top + 8 }, String(y.year)),
      ),
    ),
    s('line', { class: 'axis', x1: t.left, x2: t.w - 10, y1: t.base, y2: t.base }),
    s('text', { class: 'scale', x: t.left - 6, y: t.top + 8, 'text-anchor': 'end' }, String(t.max)),
    s('text', { class: 'scale', x: t.left - 6, y: t.base, 'text-anchor': 'end' }, '0'),
    ...t.ticks.map((k) =>
      s(
        'g',
        { class: f.tags.has(k.name) ? 'tick fresh' : 'tick' },
        s('title', {}, `${text(k.name, 80)} · ${about(k.at, approxTags.has(k.name))}`),
        s('line', { x1: k.x, x2: k.x, y1: t.base, y2: t.base + 6 }),
        k.row !== null &&
          s('text', { x: k.x, y: t.base + 18 + k.row * 13, 'text-anchor': 'middle' }, text(k.name, 80)),
      ),
    ),
    s(
      'g',
      { class: headApprox ? 'head approx' : 'head' },
      s('line', { x1: t.head, x2: t.head, y1: t.top, y2: t.base }),
      s('text', { x: t.head - 3, y: t.top + 20, 'text-anchor': 'end' }, 'head'),
    ),
    ...t.marks.map((m) =>
      s(
        'g',
        { class: m.release ? 'mark release' : 'mark commit' },
        s(
          'title',
          {},
          `${text(m.versions.join(', '), 160)} · ${relaysN(m.relays)} · ${about(m.at, f.approx.has(m.sha))}`,
        ),
        s('line', { x1: m.x, x2: m.x, y1: t.base, y2: m.y }),
        s('circle', { cx: m.x, cy: m.y, r: m.release ? 4 : 3 }),
      ),
    ),
  )
}

const bar = (label: string, title: string | null, pct: number, n: number, alt: boolean) =>
  h(
    'div',
    { class: 'hbar' },
    h('span', { class: 'lbl', title }, label),
    h('div', { class: 'track' }, h('div', { class: alt ? 'fill alt' : 'fill', style: `width: ${pct}%` })),
    h('span', { class: 'num muted' }, fmtN(n)),
  )

function drawUntraced(box: Element, m: GitModel): void {
  const rows = m.untraced.slice(0, GIT_ROWS.untraced)
  const max = Math.max(1, ...rows.map((t) => t.relays))
  box.replaceChildren(
    rows.length
      ? h(
          'div',
          { class: 'hbars git-untraced' },
          ...rows.map((t) =>
            bar(text(t.version, 40), text(t.version, 120), (t.relays / max) * 100, t.relays, true),
          ),
        )
      : h(
          'p',
          { class: 'git-line muted' },
          'Every reported version matches a release or a commit in the repo.',
        ),
  )
}

function drawReleases(body: Element, m: GitModel, f: Fresh): void {
  const max = Math.max(1, ...m.rows.map((r) => r.exact + r.after))
  body.replaceChildren(
    ...m.rows.slice(0, GIT_ROWS.releases).map((r) => {
      const name = text(r.name, 40)
      return h(
        'tr',
        {},
        h('td', {}, h('b', {}, name), f.tags.has(r.name) && badge()),
        h('td', { class: 'muted' }, about(r.at, f.approx.has(r.sha))),
        h('td', { class: 'hide-sm' }, h('span', { class: 'sha' }, r.sha.slice(0, 7))),
        h('td', { class: 'r' }, r.exact ? fmtN(r.exact) : '—'),
        h('td', { class: 'r' }, r.after ? fmtN(r.after) : '—'),
        h(
          'td',
          { class: 'bars hide-sm' },
          h(
            'div',
            { class: 'git-stack', title: `${fmtN(r.exact)} on ${name} · ${fmtN(r.after)} after` },
            h('span', { class: 'release', style: `width: ${(r.exact / max) * 100}%` }),
            h('span', { class: 'commit', style: `width: ${(r.after / max) * 100}%` }),
          ),
        ),
      )
    }),
  )
}

function drawLag(share: Element, legend: Element | null, m: GitModel): void {
  const parts = lagParts(m)
  share.replaceChildren(
    ...parts.map((p) =>
      h('span', { class: `lag-${p.key}`, style: `width: ${p.pct}%`, title: `${p.label} · ${fmtN(p.n)}` }),
    ),
  )
  legend?.replaceChildren(
    ...parts.map((p) => h('span', {}, h('i', { class: `lag-${p.key}` }), ` ${p.label} ${p.pct.toFixed(1)}%`)),
  )
}

function drawCommits(list: Element, git: LiveGit, m: GitModel, f: Fresh, n: number): void {
  list.replaceChildren(
    ...git.commits.slice(0, n).map((c) => {
      const relays = m.deployed[c.sha] ?? 0
      const fresh = c.sha === f.head
      const subject = text(c.subject, 160)
      return h(
        'li',
        {},
        h('span', { class: 'sha' }, c.sha.slice(0, 7)),
        fresh
          ? h('span', { class: 'subj muted' }, 'latest commit', badge())
          : h('span', { class: 'subj', title: `${subject} · ${text(c.author, 60)}` }, subject),
        relays > 0
          ? h('span', { class: 'badge live', title: 'relays reporting this commit' }, relaysN(relays))
          : h('span'),
        ageOf(c.at, f.approx.has(c.sha), 'when muted'),
      )
    }),
  )
}

/** Draw every source view under `root` from the git data; `caught` marks what is new in it. */
export function drawGit(
  root: ParentNode,
  git: LiveGit,
  versions: Record<string, number>,
  caught: CaughtUp | null = null,
): void {
  const f: Fresh = caught
    ? {
        tags: new Set(caught.tags.map((t) => t.name)),
        approx: caught.approx,
        head: caught.head ? caught.git.head.sha : null,
      }
    : NOTHING
  const m = gitModel(versions, git)
  const at = (name: string) => root.querySelector<HTMLElement>(`[data-git="${name}"]`)
  const put = (name: string, value: string) => {
    const el = at(name)
    if (el) el.textContent = value
  }
  const headApprox = f.approx.has(git.head.sha)
  const latestNew = !!m.latest && f.tags.has(m.latest.name)
  const latestApprox = !!m.latest && f.approx.has(m.latest.sha)

  // the page's facts and figures
  // how many commits the new head brings isn't known, only that there are more
  const commitCount = countOf(git.commitCount, 'commit')
  put('commit-count', f.head ? commitCount.replace(' ', '+ ') : commitCount)
  put('tag-count', countOf(git.tags.length, 'tag'))
  const headAt = at('head-at')
  headAt?.replaceWith(ageOf(git.head.at, headApprox, headAt.className || undefined, 'head-at'))
  for (const v of gitVitals(m)) {
    const tile = root.querySelector(`[data-git-vital="${v.key}"]`)
    const value = tile?.querySelector('.px-kpi')
    if (value) value.textContent = v.value
    tile
      ?.querySelector('.unit')
      ?.replaceChildren(
        ...(v.at === undefined ? [v.unit] : [ageOf(v.at, latestApprox), ...(latestNew ? [badge()] : [])]),
      )
  }

  // the summary's latest release
  put('releases-count', releasesLine(m))
  const latest = at('latest')
  const line = at('latest-line')
  if (latest && line && m.latest) {
    latest.querySelector('.px-kpi')!.replaceChildren(text(m.latest.name, 40))
    latest
      .querySelector('.muted')!
      .replaceChildren(
        `latest · ${about(m.latest.at, latestApprox)} · `,
        ageOf(m.latest.at, latestApprox),
        ...(latestNew ? [badge()] : []),
      )
    line.textContent = latestLine(m)
    latest.hidden = line.hidden = false
    at('no-release')?.remove()
  }

  // charts and lists
  const svg = root.querySelector('svg[data-git="timeline"]')
  if (svg) {
    const [, , w = 0, height = 0] = (svg.getAttribute('viewBox') ?? '').split(' ').map(Number)
    const since = svg.getAttribute('data-since')
    const from = since === null ? undefined : Number(since)
    const approxTags = new Set(git.tags.filter((t) => f.approx.has(t.sha)).map((t) => t.name))
    drawTimeline(svg, timeline(m, git, { w, h: height, since: from }), f, headApprox, approxTags)
    const box = svg.closest<HTMLElement>('section:not(.git-summary), .git-mini')
    if (box) box.hidden = !m.builds.some((b) => from === undefined || b.at >= from)
  }
  const lag = at('lag')
  if (lag) drawLag(lag, at('lag-legend'), m)
  put('traced', `${fmtN(m.traced)} traced`)
  const oldest = Math.max(1, ...m.ages.map((a) => a.relays))
  at('ages')?.replaceChildren(
    ...m.ages.map((a) => bar(a.label, null, (a.relays / oldest) * 100, a.relays, false)),
  )
  const untraced = at('untraced')
  if (untraced) drawUntraced(untraced, m)
  const releases = at('releases')
  if (releases) {
    drawReleases(releases, m, f)
    const box = releases.closest<HTMLElement>('section')
    if (box) box.hidden = !m.rows.length
  }
  const commits = at('commits')
  if (commits)
    drawCommits(
      commits,
      git,
      m,
      f,
      commits.closest('.git-summary') ? GIT_ROWS.summaryCommits : GIT_ROWS.commits,
    )
}

/** The page's git data as GitFresh.astro wrote it; null when it can't be read. */
export function pageGit(line: HTMLElement): { git: LiveGit; versions: Record<string, number> } | null {
  try {
    const v = JSON.parse(line.dataset.gitLive ?? '') as { git?: LiveGit; versions?: Record<string, number> }
    return v.git?.ngit && v.versions ? { git: v.git, versions: v.versions } : null
  } catch {
    return null
  }
}

/** Show what `state` adds to the page. Returns whether it added anything. */
export function applyState(line: HTMLElement, state: NgitState, now: number): boolean {
  const page = pageGit(line)
  const caught = page && catchUp(page.git, Object.keys(page.versions), state, now)
  if (!page || !caught) return false
  drawGit(line.closest('main') ?? line.ownerDocument, caught.git, page.versions, caught)
  const { items, verb } = caughtUpLine(caught)
  line.replaceChildren(
    h('i', { 'aria-hidden': 'true' }),
    h(
      'span',
      {},
      ...items.flatMap((x, i): Kid[] => [
        i > 0 && (i === items.length - 1 ? ' and ' : ', '),
        x.name ? h('b', {}, text(x.text, 40)) : x.text,
      ]),
      ` ${verb} · `,
      ageOf(caught.at, true),
    ),
  )
  line.hidden = false
  applyDisplay(line.ownerDocument)
  return true
}

/** A state read a moment ago serves the family's other page too. */
const KEEP_MS = 5 * 60_000
const read = new Map<string, { state: NgitState; until: number }>()

/** Read the repository's state once and catch the page up with it. */
export async function catchUpPage(
  line: HTMLElement,
  signal: AbortSignal,
  rt: () => Runtime = getRuntime,
  now: () => number = Date.now,
): Promise<boolean> {
  const src = pageGit(line)?.git.ngit
  if (!src || prefs().get('table.live') === false) return false
  const relays = (TEST_OVERRIDES && testRelayOverride(location.search)) || liveRelaysOf(src.relays.join(','))
  if (!relays.length) return false
  const key = `${src.pubkey}:${src.identifier}`
  const kept = read.get(key)
  const state =
    kept && kept.until > now() ? kept.state : await readNgitState(rt().pool, { ...src, relays }, signal)
  if (!state || signal.aborted) return false
  if (state !== kept?.state) read.set(key, { state, until: now() + KEEP_MS })
  return applyState(line, state, Math.floor(now() / 1000))
}

let installed = false
/** Catch the page up now and after each soft navigation; leaving a page drops its read. */
export function installGitLive(doc: Document = document): void {
  if (installed) return
  installed = true
  const done = new WeakSet<Element>()
  let leave = new AbortController()
  const run = () => {
    for (const line of doc.querySelectorAll<HTMLElement>('[data-git-live]')) {
      if (done.has(line) || line.closest('.choreo-ghost')) continue // not a leaving page's inert copy
      done.add(line)
      catchUpPage(line, leave.signal).catch(() => {}) // the page stays as it is
    }
  }
  run()
  doc.addEventListener('astro:page-load', run)
  doc.addEventListener('astro:before-swap', () => {
    leave.abort()
    leave = new AbortController()
  })
}
