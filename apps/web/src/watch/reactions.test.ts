import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  type Event,
  type EventTemplate,
} from 'nostr-tools/pure'
import { matchFilter, type Filter } from 'nostr-tools/filter'
import { reactionChannel, reactionTargets } from './reactions.ts'
import { reactionTemplate } from './reaction-events.ts'

const key = generateSecretKey()
const owner = getPublicKey(key)
const other = generateSecretKey()
const author = getPublicKey(other)
const canonical = 'https://nostr.watch/live/'
const shared = ['wss://common.example', 'wss://blocked.example']
const routes = { shared, indexers: ['wss://index.example'] }
const now = () => Math.floor(Date.now() / 1000)
const signed = (kind: number, tags: string[][], sk = key) =>
  finalizeEvent({ kind, tags, content: '', created_at: now() }, sk)
const emoji = ['emoji', 'hello', 'https://cdn.example/hello.png']
const rocket = { content: '🚀' }
const network = [
  signed(10002, [
    ['r', 'wss://write.example', 'write'],
    ['r', 'wss://read.example', 'read'],
    ['r', 'wss://blocked.example'],
    ['r', 'wss://127.0.0.1'],
  ]),
  signed(10006, [['relay', 'wss://blocked.example']]),
]

type Options = Parameters<typeof reactionChannel>[0]
function fixture(records: Event[] = network, overrides: Partial<Options> = {}) {
  const receive = vi.fn()
  const unsubscribe = vi.fn()
  const signEvent = vi.fn(async (template: EventTemplate) => finalizeEvent(template, key))
  const req = vi.fn((urls: string[], filters: Filter[]) => ({
    subscribe({ next }: { next: (m: unknown) => void }) {
      for (const event of records) {
        if (filters.some((f) => matchFilter(f, event))) next({ type: 'EVENT', event })
      }
      for (const from of urls) next({ type: 'EOSE', from })
      return { unsubscribe: vi.fn() }
    },
  }))
  const publish = vi.fn(async (_urls: string[], _event: Event) => [{ ok: true }])
  let stream!: { next: (e: Event) => void; error: () => void }
  const subscription = vi.fn((_urls: string[], _filter: Filter) => ({
    subscribe(callbacks: typeof stream) {
      stream = callbacks
      return { unsubscribe }
    },
  }))
  const channel = reactionChannel({
    pool: { req, subscription, publish } as unknown as Options['pool'],
    account: { type: 'extension', pubkey: owner, signEvent },
    active: () => true,
    canonical,
    routes,
    onReaction: receive,
    ...overrides,
  })
  return { channel, req, subscription, unsubscribe, publish, signEvent, receive, stream: () => stream }
}

afterEach(() => vi.useRealTimers())

describe('Live reaction channel', () => {
  it('uses the canonical page without fragments and does not sign or query an account for guests', async () => {
    expect(reactionTargets(canonical + '?test=1#focus')).toEqual([canonical, canonical.slice(0, -1)])
    const f = fixture([], { account: null })
    f.channel.watch(true)
    await Promise.resolve()
    expect(f.subscription).toHaveBeenCalledWith(
      shared,
      expect.objectContaining({ kinds: [17], '#k': ['web'], '#i': [canonical, canonical.slice(0, -1)] }),
      { eventStore: null },
    )
    await f.channel.loadEmoji(vi.fn())
    await expect(f.channel.send(rocket)).rejects.toThrow('Sign in')
    expect(f.req).not.toHaveBeenCalled()
    expect(f.publish).not.toHaveBeenCalled()
    f.channel.close()
  })

  it('skips blocked, private and read-only destinations and deduplicates relay echoes', async () => {
    const f = fixture()
    f.channel.watch(true)
    await f.channel.send(rocket)
    expect(f.subscription.mock.calls[0]![0]).toEqual([shared[0], 'wss://read.example'])
    expect(f.publish.mock.calls.map(([urls]) => urls)).toEqual([[shared[0]], ['wss://write.example']])
    const posted = f.publish.mock.calls[0]![1]
    f.stream().next(posted)
    expect(f.receive).toHaveBeenCalledTimes(1)
    expect(f.receive).toHaveBeenCalledWith(rocket)
    f.channel.close()
    expect(f.unsubscribe).toHaveBeenCalledOnce()
  })

  it('only follows the author and d tag of sets referenced by the latest public emoji list', async () => {
    const address = '30030:' + author + ':bonus:art'
    const f = fixture([
      signed(10030, [['a', address]]),
      signed(30030, [['d', 'bonus:art'], emoji], other),
      signed(
        30030,
        [
          ['d', 'other'],
          ['emoji', 'other', 'https://cdn.example/other.png'],
        ],
        other,
      ),
    ])
    const update = vi.fn()
    await f.channel.loadEmoji(update)
    expect(f.req.mock.calls.at(-1)?.[1]).toEqual([
      { kinds: [30030], authors: [author], '#d': ['bonus:art'], limit: 1 },
    ])
    expect(update).toHaveBeenLastCalledWith([{ content: ':hello:', emoji: [...emoji, address] }])
    f.channel.close()
  })

  it('never sends a signer-altered event or publishes after the account changes', async () => {
    let active = true
    const f = fixture([], { active: () => active })
    f.signEvent.mockImplementationOnce(async (template) => {
      template.tags[1]![1] = 'https://other.example/'
      return finalizeEvent(template, key)
    })
    await expect(f.channel.send(rocket)).rejects.toThrow('Unexpected')
    f.signEvent.mockImplementationOnce(async (template) => {
      active = false
      return finalizeEvent(template, key)
    })
    await f.channel.send(rocket)
    expect(f.publish).not.toHaveBeenCalled()
    f.channel.close()
  })

  it('reports rejection without showing a local success and honors read-only accounts', async () => {
    const f = fixture()
    f.publish.mockResolvedValue([{ ok: false }])
    await expect(f.channel.send(rocket)).rejects.toThrow(AggregateError)
    expect(f.receive).not.toHaveBeenCalled()
    f.channel.close()
    const readonly = fixture([], { account: { type: 'readonly', pubkey: owner, signEvent: f.signEvent } })
    await expect(readonly.channel.send(rocket)).rejects.toThrow('Sign in')
    expect(readonly.publish).not.toHaveBeenCalled()
    readonly.channel.close()
  })

  it('stops receiving and cancels pending reconnects when hidden', async () => {
    vi.useFakeTimers()
    const f = fixture([], { account: null })
    f.channel.watch(true)
    await Promise.resolve()
    const old = f.stream()
    old.error()
    f.channel.watch(false)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(f.subscription).toHaveBeenCalledOnce()
    f.channel.watch(true)
    await Promise.resolve()
    const signed = finalizeEvent(reactionTemplate(canonical, rocket, now()), other)
    old.next(signed)
    f.stream().next({ ...signed, sig: '0'.repeat(128) })
    expect(f.receive).not.toHaveBeenCalled()
    f.stream().next(signed)
    expect(f.receive).toHaveBeenCalledOnce()
    f.channel.close()
    expect(f.unsubscribe).toHaveBeenCalledTimes(2)
  })
})
