import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'
import { devTwins, twinUrl } from './dev-twins.mjs'

describe('dev twins (qol #9)', () => {
  it('serves the data.json and index.md twins at their static URLs in astro dev', () => {
    expect(twinUrl('/relays/data.json')).toBe('/relays/data.json/')
    expect(twinUrl('/data.json?v=2')).toBe('/data.json/?v=2')
    expect(twinUrl('/about/index.md')).toBe('/about/index.md/')
    expect(twinUrl('/relays/')).toBe('/relays/')
    expect(twinUrl('/relays/data.json/')).toBe('/relays/data.json/')
    expect(twinUrl('/x/data.jsonp')).toBe('/x/data.jsonp')
  })
  it('is a dev-server middleware only (no build hook)', () => {
    expect(Object.keys(devTwins.hooks)).toEqual(['astro:server:setup'])
    const used: ((req: { url?: string }, res: unknown, next: () => void) => void)[] = []
    devTwins.hooks['astro:server:setup']({
      server: { middlewares: { use: (f: (typeof used)[number]) => used.push(f) } },
    } as never)
    const req = { url: '/monitors/data.json' }
    let nexted = false
    used[0]!(req, null, () => (nexted = true))
    expect(req.url).toBe('/monitors/data.json/')
    expect(nexted).toBe(true)
  })
  it('resolves /live before the dev server checks trailing slashes', () => {
    const httpServer = new EventEmitter()
    let seen: string | undefined
    httpServer.on('request', (req) => (seen = req.url))
    devTwins.hooks['astro:server:setup']({
      server: { httpServer, middlewares: { use() {} } },
    } as never)
    for (const [url, expected] of [
      ['/live', '/live/'],
      ['/live?view=map', '/live/?view=map'],
      ['/live/', '/live/'],
      ['/live/snapshot.json', '/live/snapshot.json'],
      ['/lively', '/lively'],
    ] as const) {
      httpServer.emit('request', { url })
      expect(seen).toBe(expected)
    }
  })
})
