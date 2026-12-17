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
  it('envelope shape', () => {
    expect(envelope('k', '/', snap, 1)).toMatchObject({
      kind: 'k',
      path: '/',
      data: 1,
      source: snap.meta.source,
    })
  })
})
