import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import type { Nip66Sample } from '../fixture.ts'
import { startMockRelay } from '../test/mock-relay.ts'
import { applesauceIo } from './io.ts'
import { collect } from './collect.ts'

const sample = JSON.parse(
  readFileSync(new URL('../../../fixtures/nip66.sample.json', import.meta.url), 'utf8'),
) as Nip66Sample
const reports = sample.events.filter((e) => e.kind === 30166).slice(0, 30)

const closers: (() => Promise<void>)[] = []
afterEach(async () => {
  while (closers.length) await closers.pop()!()
})

describe('applesauceIo against a NIP-01 relay without NIP-77', () => {
  it('REQ resolves on EOSE with every matching event', async () => {
    const relay = await startMockRelay(reports)
    closers.push(relay.close)
    const io = applesauceIo()
    try {
      const r = await io.req(relay.url, { kinds: [30166] }, 5000)
      expect(r.eose).toBe(true)
      expect(r.events).toHaveLength(reports.length)
      expect(Object.keys(r.events[0]!).sort()).toEqual([
        'content',
        'created_at',
        'id',
        'kind',
        'pubkey',
        'sig',
        'tags',
      ])
    } finally {
      io.close()
    }
  })

  it('a relay that stays silent is given up on early, then skipped; one that answers is not', async () => {
    const mute = await startMockRelay(reports, { silent: true })
    const ok = await startMockRelay(reports)
    closers.push(mute.close, ok.close)
    const io = applesauceIo(undefined, 200)
    try {
      const t = Date.now()
      expect(await io.req(mute.url, { kinds: [30166] }, 30_000)).toMatchObject({
        eose: false,
        error: expect.stringMatching(/nothing received/),
      })
      expect(await io.req(mute.url, { kinds: [30166] }, 30_000)).toMatchObject({
        events: [],
        error: expect.stringMatching(/skipped/),
      })
      expect(Date.now() - t).toBeLessThan(5000)
      expect((await io.req(ok.url, { kinds: [30166] }, 5000)).eose).toBe(true)
    } finally {
      io.close()
    }
  })

  it('a REQ that never answers times out as not-EOSE', async () => {
    const relay = await startMockRelay(reports, { silent: true })
    closers.push(relay.close)
    const io = applesauceIo()
    try {
      const r = await io.req(relay.url, { kinds: [30166] }, 300)
      expect(r).toMatchObject({ eose: false, error: expect.stringMatching(/timeout/) })
    } finally {
      io.close()
    }
  })

  it('NIP-77 refused (NEG-ERR) is reported as unsupported, and collect pages with REQ instead', async () => {
    const relay = await startMockRelay(reports)
    closers.push(relay.close)
    const io = applesauceIo()
    try {
      const s = await io.sync(relay.url, { kinds: [30166] }, [], 5000)
      expect(s.complete).toBe(false)
      const c = await collect(io, relay.url, { kinds: [30166] }, { timeoutMs: 5000 })
      expect(c.method).toBe('req')
      expect(c.events).toHaveLength(reports.length)
    } finally {
      io.close()
    }
  })

  it('a sync that never answers is cut at the timeout and reported incomplete', async () => {
    const relay = await startMockRelay(reports, { silent: true })
    closers.push(relay.close)
    const io = applesauceIo()
    try {
      const s = await io.sync(relay.url, { kinds: [30166] }, [], 300)
      expect(s).toMatchObject({ complete: false })
    } finally {
      io.close()
    }
  })
})
