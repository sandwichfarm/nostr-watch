import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { get } from 'svelte/store'
import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  type Event,
  type EventTemplate,
} from 'nostr-tools/pure'
import type { Filter } from 'nostr-tools/filter'
import type { Runtime } from '../runtime/store.ts'
import { LocalMonitor } from '../local/monitor.ts'
import { queryRelays } from '../sources/relay-query.ts'
import { PersonalSession, type Account } from './session.ts'
import { listKey, newSet, RELAYS, withRelay } from './lists.ts'
import { requestEvents } from './transport.ts'

const indexer = 'wss://index.example'
const outbox = 'wss://outbox.example'
const blocked = 'wss://blocked.example'
const now = () => Math.floor(Date.now() / 1000)
type Receiver = { next: (message: object) => void; complete: () => void; error: (e: Error) => void }
function setup(type = 'extension') {
  const key = generateSecretKey()
  const pubkey = getPublicKey(key)
  const signEvent = vi.fn(async (template: EventTemplate) => finalizeEvent(template, key))
  const account = { type, pubkey, signEvent } as unknown as Account
  const record = (kind: number, tags: string[][], created_at = now() - 10, content = '') =>
    finalizeEvent({ kind, tags, created_at, content }, key)
  const events = [
    record(0, [], now() - 10, '{"name":"Rowan"}'),
    record(RELAYS, [
      ['r', outbox, 'write'],
      ['r', 'wss://read.example', 'read'],
    ]),
    record(10006, [['relay', blocked]]),
  ]
  const unsubscribe = vi.fn()
  let mode: 'EOSE' | 'CLOSED' | 'stall' = 'EOSE'
  const req = vi.fn((relays: string[], _filters: Filter[]) => ({
    subscribe(o: Receiver) {
      if (mode !== 'stall')
        for (const from of relays) {
          // Return unrelated events too, so the consumer has to enforce the filters.
          for (const event of events) o.next({ type: 'EVENT', from, event })
          o.next({ type: mode, from })
        }
      return { unsubscribe }
    },
  }))
  const publish = vi.fn(async (_targets: string[], _event: Event) => [{ ok: true }, { ok: false }])
  const pool = { req, publish } as unknown as Runtime['pool']
  const monitor = new LocalMonitor()
  const session = new PersonalSession(() => ({ pool }) as Runtime, monitor)
  const activate = async () => {
    session.activate(account, [indexer, indexer + '/', 'wss://127.0.0.1'])
    await vi.advanceTimersByTimeAsync(0)
  }
  return {
    activate,
    session,
    pool,
    monitor,
    pubkey,
    record,
    events,
    req,
    publish,
    signEvent,
    key,
    unsubscribe,
    mode: (value: typeof mode) => (mode = value),
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('document', { hidden: false })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('account discovery', () => {
  it('asks the owner first, follows their outboxes, batches follows, then refreshes incrementally while visible', async () => {
    const h = setup()
    const contacts = Array.from({ length: 172 }, (_, index) => [
      'p',
      (index + 1).toString(16).padStart(64, '0'),
    ])
    h.events.push(h.record(3, contacts))
    await h.activate()
    expect(h.req.mock.calls.map(([relays]) => relays)).toEqual([
      [indexer],
      [outbox],
      [indexer],
      [indexer],
      [indexer],
    ])
    const batches = h.req.mock.calls.slice(2).map(([, filters]) => filters[0]!)
    expect(batches.map((f) => f.authors!.length)).toEqual([80, 80, 12])
    expect(batches[0]!.kinds).toContain(10002)
    expect(batches[0]!.since).toBeUndefined()
    const state = get(h.session)
    expect(state).toMatchObject({ ready: true, syncing: false, network: { profile: { name: 'Rowan' } } })
    expect(get(h.monitor).blocked.has(blocked)).toBe(true)
    expect(h.publish).not.toHaveBeenCalled()
    expect(h.signEvent).not.toHaveBeenCalled()
    h.req.mockClear()
    vi.stubGlobal('document', { hidden: true })
    await vi.advanceTimersByTimeAsync(300000)
    expect(h.req).not.toHaveBeenCalled()
    vi.stubGlobal('document', { hidden: false })
    h.events.push(h.record(0, [], now(), '{"name":"Updated"}'))
    await vi.advanceTimersByTimeAsync(300000)
    expect(h.req.mock.calls[0]![0]).toEqual([indexer, outbox])
    expect(h.req.mock.calls.at(-1)![1][0]!.since).toBe(Math.floor(state.refreshed / 1000) - 300)
    expect(get(h.session).network!.profile.name).toBe('Updated')
    h.session.activate(null, [])
    expect(get(h.session).network).toBeNull()
    expect(get(h.monitor).total).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })
  it('does not allow a failed read or a read-only profile to turn into a write', async () => {
    const h = setup()
    h.mode('CLOSED')
    await h.activate()
    expect(get(h.session).ready).toBe(false)
    await expect(h.session.publish(newSet('room', []))).rejects.toThrow(/sync/)
    expect(h.signEvent).not.toHaveBeenCalled()
    const ro = setup('readonly')
    await ro.activate()
    expect(get(ro.session).readOnly).toBe(true)
    await expect(ro.session.publish(newSet('room', []))).rejects.toThrow(/signer/)
    expect(ro.signEvent).not.toHaveBeenCalled()
  })
  it('cancels pending subscriptions and drops late updates on sign out', async () => {
    const h = setup()
    h.mode('stall')
    await h.activate()
    expect(get(h.session).syncing).toBe(true)
    h.session.activate(null, [])
    expect(h.unsubscribe).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(6000)
    expect(get(h.session).network).toBeNull()
  })
  it('enforces author and coordinate filters and deduplicates verified results across relays', async () => {
    const h = setup()
    const signal = new AbortController().signal
    const accept = vi.fn()
    const e = h.record(30002, [['d', 'club']])
    h.events.push({ ...e, sig: 'bad' }, h.record(30002, [['d', 'other']]), e)
    expect(
      await requestEvents(
        h.pool,
        [indexer, outbox],
        [{ authors: [h.pubkey], kinds: [30002], '#d': ['club'] }],
        signal,
        accept,
      ),
    ).toBe(true)
    expect(accept).toHaveBeenCalledOnce()
    expect(accept).toHaveBeenCalledWith(e)
    expect(h.unsubscribe).toHaveBeenCalledOnce()
    h.mode('stall')
    const pending = queryRelays(h.pool, [indexer], [], accept, signal, 1000)
    await vi.advanceTimersByTimeAsync(1000)
    expect((await pending).answered).toBe(false)
    expect(h.unsubscribe).toHaveBeenCalledTimes(2)
  })
})

describe('publishing only after an explicit edit', () => {
  it('checks the newest list before signing, accepts signers that populate fields, and counts only OKs', async () => {
    const h = setup()
    await h.activate()
    const current = get(h.session).network!.lists.find((l) => l.key === listKey(RELAYS))!
    const changed = withRelay(withRelay(current, blocked), 'wss://new.example', 'write')
    await expect(h.session.publish(changed)).resolves.toBe(1)
    expect(h.signEvent).toHaveBeenCalledOnce()
    const [targets, signed] = h.publish.mock.calls[0]!
    expect(targets).toEqual([indexer, outbox, 'wss://new.example'])
    expect(signed).toMatchObject({ kind: RELAYS, pubkey: h.pubkey })
    expect(get(h.session).network!.lists[0]!.entries).toEqual(changed.entries)
    expect(get(h.session).network!.relays.some((r) => r.url === blocked)).toBe(false)
  })

  it('protects drafts from concurrent changes, mismatched signatures and publication rejection', async () => {
    const h = setup()
    await h.activate()
    const stale = get(h.session).network!.lists[0]!
    h.events.push(h.record(RELAYS, [['r', 'wss://new.example']], now()))
    await expect(h.session.publish(stale)).rejects.toThrow(/changed elsewhere/)
    expect(h.signEvent).not.toHaveBeenCalled()
    const draft = newSet('Friends', [])
    h.signEvent.mockImplementationOnce(async (template) =>
      finalizeEvent({ ...template, tags: [['d', 'changed']] }, h.key),
    )
    await expect(h.session.publish(draft)).rejects.toThrow(/unexpected event/)
    expect(h.publish).not.toHaveBeenCalled()
    h.publish.mockResolvedValueOnce([{ ok: false }])
    await expect(h.session.publish(draft)).rejects.toThrow(/draft/)
    expect(get(h.session).network!.lists.some((l) => l.key === draft.key)).toBe(false)
    expect(get(h.session).saving).toBe(false)
    h.mode('CLOSED')
    await expect(h.session.publish(draft)).rejects.toThrow(/confirm/)
  })

  it('stops a late signature after sign-out and refuses a second in-flight publish', async () => {
    const h = setup()
    await h.activate()
    h.signEvent.mockImplementationOnce(async (template) => {
      h.session.activate(null, [])
      return finalizeEvent(template, h.key)
    })
    const draft = newSet('Friends', [])
    const pending = h.session.publish(draft)
    await expect(h.session.publish(draft)).rejects.toThrow(/sync/)
    await expect(pending).rejects.toThrow(/account changed/)
    expect(h.publish).not.toHaveBeenCalled()
    expect(get(h.session).network).toBeNull()
  })
})

describe('following one person', () => {
  const target = 'e771af0b05c8e95fcdf6feb3500544d2fb1ccd384788e9f490bb3ee28e8ed66f'
  const friend = 'a'.repeat(64)

  it('appends to the newest contact list, keeping every tag and the content, and is a no-op once followed', async () => {
    const h = setup()
    const tags = [
      ['p', friend, 'wss://hint.example', 'pal'],
      ['t', 'nostr'],
    ]
    h.events.push(h.record(3, tags, now() - 20, '{"wss://legacy.example":{}}'))
    await h.activate()
    await expect(h.session.follow(target)).resolves.toBe(1)
    expect(h.signEvent).toHaveBeenCalledOnce()
    const [targets, signed] = h.publish.mock.calls[0]!
    expect(targets).toEqual([indexer, outbox])
    expect(signed).toMatchObject({ kind: 3, pubkey: h.pubkey, content: '{"wss://legacy.example":{}}' })
    expect(signed.tags).toEqual([...tags, ['p', target]])
    expect(get(h.session).network!.follows).toEqual([friend, target])
    expect(get(h.session).saving).toBe(false)
    await expect(h.session.follow(target)).resolves.toBe(0)
    expect(h.signEvent).toHaveBeenCalledOnce()
  })

  it('never writes a contact list it could not read first', async () => {
    const h = setup()
    await h.activate()
    await expect(h.session.follow(target)).rejects.toThrow(/not found/)
    await expect(h.session.follow(h.pubkey)).rejects.toThrow(/nothing to follow/)
    h.events.push(h.record(3, [['p', friend]]))
    h.mode('CLOSED')
    await expect(h.session.follow(target)).rejects.toThrow(/confirm/)
    h.mode('EOSE')
    h.signEvent.mockImplementationOnce(async (template) => finalizeEvent({ ...template, tags: [] }, h.key))
    await expect(h.session.follow(target)).rejects.toThrow(/unexpected event/)
    h.publish.mockResolvedValueOnce([{ ok: false }])
    await expect(h.session.follow(target)).rejects.toThrow(/not following yet/)
    expect(h.publish).toHaveBeenCalledOnce()
    expect(get(h.session).network!.follows).toEqual([friend])

    const reader = setup('readonly')
    reader.events.push(reader.record(3, [['p', friend]]))
    await reader.activate()
    await expect(reader.session.follow(target)).rejects.toThrow(/signer/)
    expect(reader.signEvent).not.toHaveBeenCalled()
  })
})
