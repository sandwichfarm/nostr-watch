import { describe, expect, it } from 'vitest'
import {
  forgeLink,
  gitModel,
  releaseTags,
  repoAddress,
  timeline,
  traceVersion,
  versionHashes,
  versionRef,
  type SoftwareGit,
} from './software-git'

const DAY = 86400
const T0 = 1_780_000_000
const sha = (c: string) => c.repeat(40).slice(0, 40)
// a repo: releases 1.0.0 (day 0), 1.1.0-beta1 (day 40), 1.1.0 (day 50), 1.2.0 (day 100); head at day 130
const git: SoftwareGit = {
  repo: 'https://github.com/example/relay',
  fetchedAt: T0 + 140 * DAY,
  head: { sha: sha('e'), at: T0 + 130 * DAY, author: 'a', subject: 'head' },
  commitCount: 200,
  tags: [
    { name: 'v1.2.0', sha: sha('d'), at: T0 + 100 * DAY },
    { name: 'v1.1.0', sha: sha('c'), at: T0 + 50 * DAY },
    { name: 'v1.1.0-beta1', sha: sha('b'), at: T0 + 40 * DAY },
    { name: 'v1.0.0', sha: sha('a'), at: T0 },
  ],
  commits: [{ sha: sha('e'), at: T0 + 130 * DAY, author: 'a', subject: 'head' }],
  weeks: Array(52).fill(0),
  resolved: {
    eeeeeee: { sha: sha('e'), at: T0 + 130 * DAY },
    '1234abc': { sha: sha('1'), at: T0 + 60 * DAY },
  },
}

describe('versionRef', () => {
  it('reads git describe, Go pseudo-versions, bare hashes and dirty marks', () => {
    expect(versionRef('1.1.2-148-g4cd3cf6')).toMatchObject({ tag: '1.1.2', ahead: 148, hash: '4cd3cf6' })
    expect(versionRef('v1.2.3-0.20260609002745-c8b61d22902c+dirty')).toMatchObject({
      hash: 'c8b61d22902c',
      dirty: true,
      clean: 'v1.2.3-0.20260609002745-c8b61d22902c',
    })
    expect(versionRef('v0.0.0-20261109163518-a7f8d4c1b502').hash).toBe('a7f8d4c1b502')
    expect(versionRef('strfry v315-3cff8c9').hash).toBe('3cff8c9')
    expect(versionRef('0.7.0+b7130f8.dirty')).toMatchObject({ hash: 'b7130f8', dirty: true })
  })
  it('never takes a plain number for a hash', () => {
    expect(versionRef('0.7.0').hash).toBeNull()
    expect(versionRef('20260711').hash).toBeNull()
    expect(versionRef('1234567').hash).toBeNull()
  })
  it('collects each hash once', () => {
    expect(versionHashes(['1.0-1-gabcdef1', 'x abcdef1', '1.0'])).toEqual(['abcdef1'])
  })
})

describe('traceVersion', () => {
  it('matches release tags with or without v, a package prefix or the family name', () => {
    expect(traceVersion('1.2.0', 3, git)).toMatchObject({ kind: 'release', tag: 'v1.2.0' })
    expect(traceVersion('relay 1.1.0', 1, git)).toMatchObject({ kind: 'release', tag: 'v1.1.0' })
    const pkg = { ...git, tags: [{ name: 'relay@3.19.0', sha: sha('f'), at: T0 }] }
    expect(traceVersion('3.19.0', 1, pkg)).toMatchObject({ kind: 'release', tag: 'relay@3.19.0' })
  })
  it('resolves commit builds, and keeps what the repo lacks apart from what was never reported', () => {
    expect(traceVersion('1.2.0-30-geeeeeee', 2, git)).toMatchObject({ kind: 'commit', sha: sha('e') })
    expect(traceVersion('fork-9999fff', 2, git).kind).toBe('untraced')
    expect(traceVersion('9.9.9', 2, git).kind).toBe('untraced')
    expect(traceVersion('unknown', 2, git).kind).toBe('unreported')
    expect(traceVersion('(devel)', 2, git).kind).toBe('unreported')
  })
})

describe('gitModel', () => {
  const versions = {
    '1.2.0': 10, // latest
    '1.2.0-30-geeeeeee': 4, // newer than the latest release
    'v1.1.0': 3, // 1 behind
    '1.1.0-5-g1234abc': 2, // a commit after 1.1.0, before 1.2.0: 1 behind
    '1.1.0-beta1': 1, // pre-release before 1.1.0: 2 behind
    '1.0.0': 5, // 2 behind
    'fork-9999fff': 6,
    unknown: 7,
  }
  const m = gitModel(versions, git)
  it('buckets every relay by how current it is', () => {
    expect(m.total).toBe(38)
    expect(m.lag).toEqual({
      ahead: 4,
      latest: 10,
      behind1: 5,
      behind2: 6,
      behind3: 0,
      untraced: 6,
      unreported: 7,
    })
    expect(m.traced).toBe(25)
    expect(m.latest?.name).toBe('v1.2.0')
    expect(m.prereleases).toBe(1)
  })
  it('counts each release and the builds made after it', () => {
    const row = (n: string) => m.rows.find((r) => r.name === n)
    expect(row('v1.2.0')).toMatchObject({ exact: 10, after: 4 })
    expect(row('v1.1.0')).toMatchObject({ exact: 3, after: 2 })
    expect(row('v1.0.0')).toMatchObject({ exact: 5, after: 0 })
  })
  it('groups relays by commit and ages them against head', () => {
    expect(m.deployed[sha('e')]).toBe(4)
    expect(m.builds.map((b) => b.at)).toEqual([...m.builds.map((b) => b.at)].sort((a, b) => a - b))
    expect(m.ages.reduce((s, a) => s + a.relays, 0)).toBe(m.traced)
    expect(m.untraced.map((t) => t.version)).toEqual(['fork-9999fff'])
  })
  it('works for a repo with no tags', () => {
    const none = gitModel({ '1.0.0': 2, 'x-eeeeeee': 1 }, { ...git, tags: [] })
    expect(none.latest).toBeNull()
    expect(none.lag.untraced).toBe(3)
  })
})

describe('releaseTags', () => {
  it('leaves out other components’ tags when most tags are plain versions', () => {
    const t = (name: string, at: number) => ({ name, sha: sha('a'), at })
    expect(
      releaseTags([t('v2', 3), t('tool-v1', 4), t('v1', 1), t('v1.1-rc1', 2)]).map((x) => x.name),
    ).toEqual(['v2', 'v1'])
    expect(releaseTags([t('pkg@2', 2), t('pkg@1', 1)]).map((x) => x.name)).toEqual(['pkg@2', 'pkg@1'])
  })
})

describe('timeline', () => {
  it('keeps marks inside the chart and never overlaps two labels on a row', () => {
    const m = gitModel({ '1.2.0': 10, '1.0.0': 1, 'v1.1.0': 2 }, git)
    const t = timeline(m, git, { w: 600, h: 120 })
    for (const k of t.marks) {
      expect(k.x).toBeGreaterThanOrEqual(t.left)
      expect(k.x).toBeLessThanOrEqual(600)
      expect(k.y).toBeGreaterThanOrEqual(t.top - 0.001)
      expect(k.y).toBeLessThanOrEqual(t.base)
    }
    expect(t.marks[0]!.relays).toBe(10)
    expect(Math.abs(t.marks[0]!.y - t.top)).toBeLessThan(0.001)
    expect(t.ticks.every((k) => k.row !== null)).toBe(true)
  })
})

describe('repoAddress', () => {
  it('normalises forge URLs to an https clone and web address', () => {
    expect(repoAddress('git+https://github.com/hoytech/strfry.git')).toEqual({
      clone: 'https://github.com/hoytech/strfry.git',
      web: 'https://github.com/hoytech/strfry',
    })
    expect(repoAddress('https://github.com/a/b/tree/main/x')?.web).toBe('https://github.com/a/b')
    expect(repoAddress('https://gitlab.com/group/sub/repo/-/tree/main')?.web).toBe(
      'https://gitlab.com/group/sub/repo',
    )
    expect(repoAddress('https://git.sr.ht/~u/repo')).toEqual({
      clone: 'https://git.sr.ht/~u/repo',
      web: 'https://git.sr.ht/~u/repo',
    })
  })
  it('refuses anything but a plain https repository path', () => {
    for (const u of [
      'http://github.com/a/b',
      'ssh://github.com/a/b',
      'file:///etc/a/b',
      'https://user:pw@github.com/a/b',
      'https://github.com:8443/a/b',
      'https://github.com/a',
      'https://example.com/a/b?x=1',
      'armada-stack',
      null,
    ])
      expect(repoAddress(u)).toBeNull()
  })
})

describe('forgeLink', () => {
  it('links commits and tags on known forges only', () => {
    expect(forgeLink('https://github.com/a/b', 'commit', 'abc')).toBe('https://github.com/a/b/commit/abc')
    expect(forgeLink('https://gitlab.com/a/b', 'tag', 'v1')).toBe('https://gitlab.com/a/b/-/tags/v1')
    expect(forgeLink('https://git.sr.ht/~a/b', 'commits')).toBe('https://git.sr.ht/~a/b/log')
    expect(forgeLink('https://github.com/a/b', 'tag', 'a/../x')).toBe(
      'https://github.com/a/b/releases/tag/a%2F..%2Fx',
    )
    expect(forgeLink('https://example.org/a/b', 'commit', 'abc')).toBeNull()
  })
})
