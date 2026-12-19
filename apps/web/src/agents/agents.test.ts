import { describe, expect, it } from 'vitest'
import { getSnapshot } from '../data/snapshot.ts'
import { agentPages } from './pages.ts'
import { mdText } from './md.ts'
import { envelope, toJson } from './json.ts'

const snap = getSnapshot()

describe('agent twins', () => {
  it('escapes untrusted markdown and clamps it', () => {
    expect(mdText('[x](javascript:alert(1)) <b>')).toBe('\\[x\\]\\(javascript:alert\\(1\\)\\) \\<b\\>')
    expect(mdText('a\nb')).toBe('a b')
    expect(mdText(null)).toBe('')
  })
  it('covers every section and relay tab', () => {
    const pages = agentPages(snap, 5)
    const paths = pages.map((p) => p.path)
    for (const p of ['/', '/relays/', '/monitors/', '/operators/', '/software/', '/sources/', '/about/'])
      expect(paths).toContain(p)
    expect(paths.filter((p) => p.startsWith('/relays/ws'))).toHaveLength(25)
    expect(new Set(paths).size).toBe(paths.length)
  })
  it('renders every page in both formats', () => {
    for (const p of agentPages(snap, 3)) {
      const md = p.md()
      expect(md.startsWith('# ')).toBe(true)
      const j = JSON.parse(toJson(p.json())) as { path: string; snapshotAt: number }
      expect(j.path).toBe(p.path)
      expect(j.snapshotAt).toBe(snap.meta.snapshotAt)
    }
  })
  it('gives a monitor outside the build’s set its reported count, and leaves its report list out', () => {
    const m = {
      ...snap.monitors[0]!,
      relaysSeen: 0,
      relaysReported: 1324,
      reports: [['wss://a/', 5]] as [string, number][],
    }
    const pages = agentPages({ ...snap, monitors: [m] }, 1)
    const list = pages.find((p) => p.path === '/monitors/')!
    const page = pages.find((p) => p.path.startsWith('/monitors/npub1'))!
    expect(list.md()).toContain('| 1324 |')
    expect(page.md()).toContain('relays seen: 1324')
    for (const p of [list, page]) {
      expect(toJson(p.json())).toContain('"relaysReported": 1324')
      expect(toJson(p.json())).not.toContain('"reports"')
    }
  })
  it('envelope shape', () => {
    expect(envelope('k', '/', snap, 1)).toMatchObject({
      kind: 'k',
      path: '/',
      data: 1,
      source: snap.meta.source,
    })
  })
})
