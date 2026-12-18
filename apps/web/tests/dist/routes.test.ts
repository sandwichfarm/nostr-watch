import { describe, expect, it } from 'vitest'
import { exists, read } from './helpers.ts'
import { readSnapshotFile } from '../../src/snapshot/build.ts'
import { relayPath } from '../../src/domain/relay-path.ts'
import { RELAY_TABS, monitorPath, operatorPath, softwarePath } from '../../src/seo/routes.ts'

const snap = readSnapshotFile('fixtures/snapshot.fixture.json')
const file = (p: string) => `${p}index.html`

describe('routes', () => {
  it('section pages exist', () => {
    for (const p of [
      '/',
      '/relays/',
      '/monitors/',
      '/operators/',
      '/software/',
      '/sources/',
      '/about/',
      '/preferences/',
      '/relays/_/',
      '/compare/',
    ])
      expect(exists(file(p)), p).toBe(true)
    expect(exists('404.html')).toBe(true)
  })
  it('the NIP-05 names of nostr.watch and its monitors are served', () => {
    const { names, relays } = JSON.parse(read('.well-known/nostr.json')) as {
      names: Record<string, string>
      relays: Record<string, string[]>
    }
    expect(Object.keys(names)).toContain('_')
    for (const [name, pubkey] of Object.entries(names)) {
      expect(pubkey, name).toMatch(/^[0-9a-f]{64}$/)
      expect(relays[pubkey], name).not.toHaveLength(0)
    }
  })
  it('every snapshot relay has all five tabs', () => {
    const missing = snap.relays
      .flatMap((r) => RELAY_TABS.map((t) => relayPath(r.url, t.sub)!))
      .filter((p) => !exists(file(p)))
    expect(missing).toEqual([])
  })
  it('every monitor, operator and software family has a page', () => {
    const paths = [
      ...snap.monitors.map(monitorPath),
      ...snap.operators.map(operatorPath),
      ...snap.software.map(softwarePath),
    ]
    expect(paths.filter((p) => !exists(file(p)))).toEqual([])
  })
  it('relays page renders the first 100 rows without JS', () => {
    const html = read('relays/index.html')
    expect((html.match(/<tr data-relay=/g) ?? []).length).toBe(Math.min(100, snap.relays.length))
    expect(html).toContain('class="fixed-app"')
  })
})
