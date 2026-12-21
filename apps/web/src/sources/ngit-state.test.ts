import { describe, expect, it } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey, type NostrEvent } from 'applesauce-core/helpers'
import { readNgitState } from './ngit-state'
import type { RequestPool } from './relay-query'

const sk = generateSecretKey()
const pk = getPublicKey(sk)
const src = { pubkey: pk, identifier: 'relay', relays: ['wss://a.example', 'wss://b.example'] }
const event = (created_at: number, over: { d?: string; kind?: number; key?: Uint8Array } = {}) =>
  finalizeEvent(
    { kind: over.kind ?? 30618, created_at, content: '', tags: [['d', over.d ?? 'relay']] },
    over.key ?? sk,
  )
/** relays that answer with `events`, one list each */
function pool(...lists: unknown[][]) {
  const asked: unknown[] = []
  const p = {
    req: (relays: string[], filters: unknown) => ({
      subscribe(o: { next: (m: unknown) => void }) {
        asked.push(filters)
        queueMicrotask(() =>
          relays.forEach((from, i) => {
            for (const event of lists[i] ?? []) o.next({ type: 'EVENT', from, event })
            o.next({ type: 'EOSE', from })
          }),
        )
        return { unsubscribe() {} }
      },
    }),
  } as unknown as RequestPool
  return { p, asked }
}

describe('readNgitState', () => {
  it('asks for the maintainer’s state and takes the newest any relay holds', async () => {
    const { p, asked } = pool([event(100)], [event(300), event(200)])
    expect((await readNgitState(p, src))?.created_at).toBe(300)
    expect(asked).toEqual([[{ kinds: [30618], authors: [pk], '#d': ['relay'] }]])
  })
  it('refuses forged, foreign and malformed events, however new', async () => {
    const real = event(100)
    const newer = event(500)
    const { p } = pool([
      { ...newer, tags: [...newer.tags, ['refs/tags/v9', 'a'.repeat(40)]] }, // altered; carries the cached check
      { ...newer, created_at: 900 },
      event(600, { key: generateSecretKey() }),
      event(600, { d: 'other' }),
      event(600, { kind: 30617 }),
      { ...newer, sig: 'nonsense' },
      { ...newer, tags: null },
      { ...newer, tags: [['d', 'relay'], null] },
      { ...newer, tags: [null, ['d', 'relay']] },
      real,
    ])
    expect((await readNgitState(p, src))?.id).toBe(real.id)
  })
  it('is null when no relay has one, or the read was dropped', async () => {
    expect(await readNgitState(pool([]).p, src)).toBeNull()
    const gone = new AbortController()
    gone.abort()
    expect(await readNgitState(pool([event(1)]).p, src, gone.signal)).toBeNull()
  })
  it('hands on a copy, not the relay’s object', async () => {
    const e: NostrEvent = event(100)
    expect(await readNgitState(pool([e]).p, src)).not.toBe(e)
  })
})
