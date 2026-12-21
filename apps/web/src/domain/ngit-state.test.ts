import { describe, expect, it } from 'vitest'
import { catchUp, caughtUpLine, stateRefs, supersedes, type LiveGit, type NgitState } from './ngit-state'
import { gitModel, traceVersion } from './software-git'

const DAY = 86400
const T0 = 1_780_000_000
const sha = (c: string) => c.repeat(40).slice(0, 40)
const PAGE_STATE = { id: 'b'.repeat(64), created_at: T0 + 101 * DAY }
const page: LiveGit = {
  repo: 'https://gitworkshop.dev/example.com/relay',
  fetchedAt: T0 + 110 * DAY,
  head: { sha: sha('e'), at: T0 + 100 * DAY, author: 'a', subject: 'head' },
  commitCount: 200,
  tags: [
    { name: 'v1.1.0', sha: sha('c'), at: T0 + 50 * DAY },
    { name: 'v1.0.0', sha: sha('a'), at: T0 },
  ],
  commits: [
    { sha: sha('e'), at: T0 + 100 * DAY, author: 'a', subject: 'head' },
    { sha: sha('d'), at: T0 + 90 * DAY, author: 'a', subject: 'before it' },
  ],
  resolved: { '1234abc': { sha: sha('1'), at: T0 + 95 * DAY } },
  ngit: {
    pubkey: 'f'.repeat(64),
    identifier: 'relay',
    relays: ['wss://git.example'],
    state: PAGE_STATE,
    known: ['nightly'],
  },
}
const LATER = T0 + 120 * DAY
const NOW = T0 + 121 * DAY
/** a state listing what the page has, then `refs` */
const state = (refs: string[][], created_at = LATER, id = '1'.repeat(64)): NgitState => ({
  id,
  created_at,
  tags: [
    ['d', 'relay'],
    ['refs/tags/v1.0.0', sha('a')],
    ['refs/tags/v1.1.0', sha('9')],
    ['refs/tags/v1.1.0^{}', sha('c')],
    ['HEAD', 'ref: refs/heads/master'],
    ...(refs.some((r) => r[0] === 'refs/heads/master') ? [] : [['refs/heads/master', sha('e')]]),
    ...refs,
  ],
})
const caught = (refs: string[][], versions: string[] = [], at = LATER, git = page) =>
  catchUp(git, versions, state(refs, at), NOW)

describe('stateRefs', () => {
  it('peels annotated tags whichever order the refs come in, and keeps the tag object', () => {
    for (const flip of [false, true]) {
      const tags = [
        ['refs/tags/v1', sha('b')],
        ['refs/tags/v1^{}', sha('c')],
      ]
      const r = stateRefs(flip ? tags.reverse() : tags)
      expect([...r.tags]).toEqual([['v1', sha('c')]])
      expect([...r.objects]).toEqual([['v1', sha('b')]])
    }
  })
  it('leaves out malformed refs and a head that names no branch', () => {
    const r = stateRefs([
      ['refs/tags/', sha('a')],
      ['refs/tags/short', 'abc'],
      ['refs/tags/none'],
      ['refs/tags/constructor', sha('b')],
      [],
      ['HEAD', 'ref: refs/heads/gone'],
    ])
    expect([...r.tags]).toEqual([['constructor', sha('b')]])
    expect(r.head).toBeNull()
  })
})

describe('supersedes', () => {
  it('is the later event, then the lower id', () => {
    expect(supersedes({ id: 'b', created_at: 2 }, { id: 'a', created_at: 1 })).toBe(true)
    expect(supersedes({ id: 'a', created_at: 1 }, { id: 'b', created_at: 1 })).toBe(true)
    expect(supersedes({ id: 'a', created_at: 1 }, { id: 'a', created_at: 1 })).toBe(false)
  })
})

describe('catchUp', () => {
  const v12 = [
    ['refs/tags/v1.2.0', sha('7')],
    ['refs/tags/v1.2.0^{}', sha('2')],
    ['refs/heads/master', sha('3')],
  ]
  it('adds a new release and head, timed about when the state was published', () => {
    const c = caught(v12)!
    expect(c.tags).toEqual([{ name: 'v1.2.0', sha: sha('2'), at: LATER - 120 }])
    expect(c.head).toBe(true)
    expect(c.git.head).toMatchObject({ sha: sha('3'), at: LATER })
    expect(c.git.commits.map((x) => x.sha)).toEqual([sha('3'), sha('e'), sha('d')])
    expect(c.git.tags.map((t) => t.name)).toEqual(['v1.2.0', 'v1.1.0', 'v1.0.0'])
    expect([...c.approx].sort()).toEqual([sha('2'), sha('3')])
    expect(gitModel({}, c.git).latest?.name).toBe('v1.2.0')
    // the page's own data is not touched
    expect(page.tags).toHaveLength(2)
    expect(page.commits).toHaveLength(2)
  })
  it('counts a build of the new head as newer than a release tagged on another commit', () => {
    const lag = (head: string) =>
      gitModel(
        { '1.2.0-aaaaaaa': 1 },
        caught(
          [
            ['refs/tags/v1.2.0', sha('2')],
            ['refs/heads/master', head],
          ],
          ['1.2.0-aaaaaaa'],
        )!.git,
      ).lag
    expect(lag(sha('a').slice(1) + '3')).toMatchObject({ ahead: 1, latest: 0 })
    // tagged on the head itself: the build is on the release
    const same = caught([
      ['refs/tags/v1.2.0', sha('2')],
      ['refs/heads/master', sha('2')],
    ])!
    expect(same.git.tags[0]!.at).toBe(same.git.head.at)
  })
  it('ignores a state no newer than the page’s, and one that adds nothing', () => {
    expect(caught(v12, [], PAGE_STATE.created_at - 1)).toBeNull()
    expect(catchUp(page, [], { ...state(v12, PAGE_STATE.created_at), id: PAGE_STATE.id }, NOW)).toBeNull()
    expect(caught([])).toBeNull()
    const { ngit: _, ...forge } = page
    expect(caught(v12, [], LATER, forge)).toBeNull()
  })
  it('without a state of its own, a page is as new as its reading of the repository', () => {
    const { state: _, ...ngit } = page.ngit!
    const git = { ...page, ngit }
    expect(caught(v12, [], page.fetchedAt, git)).toBeNull()
    expect(caught(v12, [], page.fetchedAt + 1, git)?.tags).toHaveLength(1)
  })
  it('traces versions to a new tag by name, by commit and by an annotated tag’s own hash', () => {
    const versions = [
      '1.2.0',
      '1.2.0-2222222',
      '1.2.0-7777777a',
      '1.2.0-7777777',
      '1.3.0-3333333',
      '1.2.0-abcdef1',
    ]
    const before = versions.map((v) => traceVersion(v, 1, page).kind)
    expect(new Set(before)).toEqual(new Set(['untraced']))
    const tags = v12.map((t) => [t[0]!, t[0] === 'refs/tags/v1.2.0' ? '7777777a' + '7'.repeat(32) : t[1]!])
    tags.find((t) => t[0] === 'refs/tags/v1.2.0^{}')![1] = 'a' + '2'.repeat(39)
    tags.find((t) => t[0] === 'refs/heads/master')![1] = 'b' + '3'.repeat(39)
    const named = ['1.2.0', '1.2.0-a222222', '1.2.0-7777777a', '1.3.0-b333333', '1.2.0-abcdef1']
    const c = caught(tags, named)!
    expect(named.map((v) => traceVersion(v, 1, c.git).kind)).toEqual([
      'release',
      'commit',
      'commit',
      'commit',
      'untraced', // a hash the repository didn't publish stays unknown
    ])
    expect(traceVersion('1.2.0-7777777a', 1, c.git).sha).toBe('a' + '2'.repeat(39))
  })
  it('dates a new tag or head on a commit the page knows exactly', () => {
    const c = caught([['refs/tags/v1.2.0', sha('d')]])!
    expect(c.tags[0]).toEqual({ name: 'v1.2.0', sha: sha('d'), at: T0 + 90 * DAY })
    expect(c.approx.size).toBe(0)
    expect(c.head).toBe(false)
  })
  it('never takes back a head the page has passed', () => {
    expect(caught([['refs/heads/master', sha('d')]])).toBeNull()
    // a newer event that was still published before the page's own head was committed
    expect(caught([['refs/heads/master', sha('3')]], [], T0 + 101 * DAY + 1)).not.toBeNull()
    const ahead = { ...page, head: { ...page.head, at: T0 + 130 * DAY } }
    expect(caught([['refs/heads/master', sha('3')]], [], LATER, ahead)).toBeNull()
  })
  it('does not call a tag new when the page left it out', () => {
    expect(caught([['refs/tags/nightly', sha('4')]])).toBeNull()
  })
  it('orders tags of one state by version, and never dates one in the future', () => {
    const c = caught(
      [
        ['refs/tags/v1.9.0', sha('4')],
        ['refs/tags/v1.10.0', sha('5')],
        ['refs/tags/v1.10.0-rc1', sha('6')],
      ],
      [],
      NOW + 30 * DAY,
    )!
    expect(gitModel({}, c.git).latest?.name).toBe('v1.10.0')
    expect(gitModel({}, c.git).prereleases).toBe(1)
    expect(c.at).toBe(NOW)
    expect(c.tags.every((t) => t.at === NOW)).toBe(true)
  })
})

describe('caughtUpLine', () => {
  const said = (refs: string[][]) => {
    const l = caughtUpLine(caught(refs)!)
    return [...l.items.map((i) => i.text), l.verb.split(' ')[0]]
  }
  const tag = (n: string, c: string) => [`refs/tags/${n}`, sha(c)]
  const master = ['refs/heads/master', sha('3')]
  it('names what is new, releases first', () => {
    expect(said([master])).toEqual(['A newer head commit', 'was'])
    expect(said([tag('v1.2.0', '4')])).toEqual(['v1.2.0', 'was'])
    expect(said([tag('v1.3.0-rc1', '5'), tag('v1.2.0', '4'), master])).toEqual([
      'v1.2.0',
      'v1.3.0-rc1',
      'a newer head commit',
      'were',
    ])
    expect(said(['v1.2.0', 'v1.3.0', 'v1.4.0', 'v1.5.0'].map((n, i) => tag(n, '4567'[i]!)))).toEqual([
      'v1.5.0',
      'v1.4.0',
      '2 more tags',
      'were',
    ])
  })
})
