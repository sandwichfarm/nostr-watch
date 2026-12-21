import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey, type NostrEvent } from 'applesauce-core/helpers'
import type { Runtime } from '../../runtime/store.ts'
import type { LiveGit } from '../../domain/ngit-state.ts'
import { prefs } from '../../prefs/index.ts'
import { catchUpPage, drawGit } from './git-live.ts'

const DAY = 86400
const NOW = 1_800_000_000
const sha = (c: string) => c.repeat(40).slice(0, 40)
let sk = generateSecretKey()
/** a repository with one release, seen a day ago */
const git = (over: Partial<LiveGit> = {}): LiveGit => ({
  repo: 'https://gitworkshop.dev/example.com/relay',
  fetchedAt: NOW - DAY,
  head: { sha: sha('e'), at: NOW - 3 * DAY, author: 'a', subject: 'the old head' },
  commitCount: 1200,
  tags: [{ name: 'v1.0.0', sha: sha('a'), at: NOW - 40 * DAY }],
  commits: [{ sha: sha('e'), at: NOW - 3 * DAY, author: 'a', subject: 'the old head' }],
  resolved: {},
  ngit: {
    pubkey: getPublicKey(sk),
    identifier: 'relay',
    relays: ['wss://git.example'],
    state: { id: '0'.repeat(64), created_at: NOW - 2 * DAY },
  },
  ...over,
})
const versions = { '1.0.0': 3, '1.1.0': 2, custom: 1 }

/** the hooks of git.astro and SoftwareGitSummary.astro, drawn from the page's own data */
function mount(g: LiveGit = git()): HTMLElement {
  document.body.innerHTML = `<main>
    <p class="git-fresh" data-git-live hidden></p>
    <span data-git="commit-count">1,200 commits</span><span data-git="tag-count"></span><time data-git="head-at"></time>
    ${['latest', 'on', 'ahead', 'median', 'traced'].map((k) => `<div data-git-vital="${k}"><span class="px-kpi"></span><span class="unit"></span></div>`).join('')}
    <section id="chart"><svg data-git="timeline" viewBox="0 0 1200 250"></svg></section>
    <div data-git="lag"></div><div data-git="lag-legend"></div><div data-git="ages"></div><div data-git="untraced"></div>
    <section id="releases"><table><tbody data-git="releases"></tbody></table></section>
    <div data-git="latest"><span class="px-kpi"></span><span class="muted"></span></div>
    <p data-git="latest-line"></p>
    <ul data-git="commits"></ul></main>`
  const line = document.querySelector<HTMLElement>('[data-git-live]')!
  line.dataset.gitLive = JSON.stringify({ git: g, versions })
  drawGit(document, g, versions)
  return line
}
const state = (created_at: number, refs: string[][], key = sk): NostrEvent =>
  finalizeEvent({ kind: 30618, created_at, content: '', tags: [['d', 'relay'], ...refs] }, key)
const NEWS = [
  ['refs/tags/v1.0.0', sha('a')],
  ['refs/tags/v1.1.0', sha('7')],
  ['refs/tags/v1.1.0^{}', sha('b')],
  ['HEAD', 'ref: refs/heads/master'],
  ['refs/heads/master', sha('c')],
]
const asked = vi.fn()
const rt = (...events: unknown[]) =>
  (() => ({
    pool: {
      req: (relays: string[]) => ({
        subscribe(o: { next: (m: unknown) => void }) {
          asked(relays)
          queueMicrotask(() => {
            for (const event of events) o.next({ type: 'EVENT', from: relays[0], event })
            for (const from of relays) o.next({ type: 'EOSE', from })
          })
          return { unsubscribe() {} }
        },
      }),
    },
  })) as unknown as () => Runtime
const catchUp = (line: HTMLElement, ...events: unknown[]) =>
  catchUpPage(line, new AbortController().signal, rt(...events), () => NOW * 1000)
const $ = (q: string) => document.querySelector<HTMLElement>(q)!
const texts = (q: string) => [...document.querySelectorAll(q)].map((e) => e.textContent)

beforeEach(() => {
  sk = generateSecretKey() // a repository of its own: a state read once is kept for a few minutes
  asked.mockClear()
  vi.useFakeTimers({ now: NOW * 1000, toFake: ['Date'] })
})
afterEach(() => {
  prefs().set('table.live', true)
  vi.useRealTimers()
})

describe('catching a software page up', () => {
  it('shows a new release and head everywhere, marked as newer than the page', async () => {
    const line = mount()
    expect(texts('[data-git="untraced"] .lbl')).toEqual(['1.1.0', 'custom'])
    expect(await catchUp(line, state(NOW - 7200, NEWS))).toBe(true)

    expect(line.hidden).toBe(false)
    expect(line.textContent).toBe(
      'v1.1.0 and a newer head commit were published after this page was last updated · 2h ago',
    )
    expect($('[data-git-vital="latest"] .px-kpi').textContent).toBe('v1.1.0')
    expect($('[data-git-vital="latest"] .git-new')).not.toBeNull()
    expect($('[data-git-vital="on"] .px-kpi').textContent).toBe('33.3')
    expect($('[data-git="latest"]').textContent).toContain('v1.1.0')
    expect($('[data-git="latest-line"]').textContent).toContain('2 relays (33.3%) run it')
    expect($('[data-git="commit-count"]').textContent).toBe('1,200+ commits')
    expect($('[data-git="tag-count"]').textContent).toBe('2 tags')
    expect($('[data-git="head-at"]').hasAttribute('data-approx')).toBe(true)

    // the reported 1.1.0 moves from "not found in the repo" to the new release
    expect(texts('[data-git="untraced"] .lbl')).toEqual(['custom'])
    const [first, second] = [...document.querySelectorAll('[data-git="releases"] tr')]
    expect([...first!.children].slice(0, 4).map((c) => c.textContent)).toEqual([
      'v1.1.0new',
      '≈ 2027-01-15',
      'bbbbbbb',
      '2',
    ])
    expect(second!.querySelector('.git-new')).toBeNull()

    expect(texts('.tick.fresh text')).toEqual(['v1.1.0'])
    expect($('.head.approx')).not.toBeNull()
    const commits = [...document.querySelectorAll('[data-git="commits"] li')]
    expect(commits).toHaveLength(2)
    expect(commits[0]!.textContent).toBe('ccccccclatest commitnew2h ago')
    expect(commits[1]!.textContent).toContain('the old head')
  })

  it.each<[string, () => unknown[]]>([
    ['missing', () => []],
    ['older', () => [state(NOW - 5 * DAY, NEWS)]],
    ['nothing new', () => [state(NOW - 60, [NEWS[0]!, NEWS[3]!, ['refs/heads/master', sha('e')]])]],
    ['forged', () => [{ ...state(NOW - 60, []), tags: [['d', 'relay'], ...NEWS] }]],
    ['someone else’s', () => [state(NOW - 60, NEWS, generateSecretKey())]],
  ])('writes nothing when the state is %s', async (_, events) => {
    const line = mount()
    const mo = new MutationObserver(() => {})
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true })
    expect(await catchUp(line, ...events())).toBe(false)
    expect(asked).toHaveBeenCalledTimes(1)
    expect(mo.takeRecords()).toEqual([])
    mo.disconnect()
  })

  it('shows the first release of a repository that had none', async () => {
    const line = mount(git({ tags: [] }))
    expect($('#releases').hidden).toBe(true)
    expect($('#chart').hidden).toBe(true)
    await catchUp(line, state(NOW - 60, NEWS.slice(0, 3)))
    expect($('#releases').hidden).toBe(false)
    expect($('#chart').hidden).toBe(false)
    expect(texts('[data-git="releases"] b')).toEqual(['v1.1.0', 'v1.0.0'])
  })

  it('writes a tag name as text', async () => {
    const line = mount()
    await catchUp(line, state(NOW - 60, [['refs/tags/v2<img src=x>', sha('d')]]))
    expect(document.querySelector('img')).toBeNull()
    expect($('[data-git="releases"] b').textContent).toBe('v2<img src=x>')
  })

  it('asks once for a family’s two pages, and not at all with live updates off', async () => {
    const e = state(NOW - 60, NEWS)
    expect(await catchUp(mount(), e)).toBe(true)
    expect(await catchUp(mount(), e)).toBe(true)
    expect(asked).toHaveBeenCalledTimes(1)
    sk = generateSecretKey()
    prefs().set('table.live', false)
    expect(await catchUp(mount(), state(NOW - 60, NEWS))).toBe(false)
    expect(asked).toHaveBeenCalledTimes(1)
  })

  it('leaves a page alone whose data can’t be read', async () => {
    const line = mount()
    line.dataset.gitLive = '{'
    expect(await catchUp(line, state(NOW - 60, NEWS))).toBe(false)
    expect(asked).not.toHaveBeenCalled()
  })
})
