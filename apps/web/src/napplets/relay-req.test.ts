import { afterEach, describe, expect, it } from 'vitest'
import { WebSocketServer } from 'ws'
import { requestOnce } from './relay-req.ts'

const event = (n: number) => ({
  id: `${n}`,
  pubkey: 'p',
  sig: 's',
  kind: 0,
  created_at: n,
  tags: [],
  content: '{}',
})
const filter = { kinds: [0], authors: ['p'] }
let server: WebSocketServer | null = null
/** a relay that answers a REQ with these messages (`sub` is its subscription id) */
async function relay(answer: (sub: string, req: unknown[]) => unknown[]): Promise<string> {
  server = new WebSocketServer({ host: '127.0.0.1', port: 0 })
  await new Promise((r) => server!.once('listening', r))
  server.on('connection', (ws) =>
    ws.on('message', (raw) => {
      const req = JSON.parse(String(raw)) as unknown[]
      for (const m of answer(String(req[1]), req)) ws.send(typeof m === 'string' ? m : JSON.stringify(m))
    }),
  )
  return `ws://127.0.0.1:${(server.address() as { port: number }).port}`
}
afterEach(() => {
  for (const c of server?.clients ?? []) c.terminate()
  server?.close()
  server = null
})

describe('requestOnce', () => {
  it('sends the filter and returns the stored events at EOSE', async () => {
    let sent: unknown
    const url = await relay((sub, req) => {
      sent = req[2]
      return [
        ['EVENT', sub, event(1)],
        ['EOSE', sub],
      ]
    })
    expect(await requestOnce(url, filter, 3000)).toEqual({ events: [event(1)], eose: true })
    expect(sent).toEqual(filter)
  })
  it('skips junk and events of other subscriptions', async () => {
    const url = await relay((sub) => [
      '{',
      3,
      ['EVENT', sub, { id: 1 }],
      ['EVENT', 'x', event(1)],
      ['EOSE', sub],
    ])
    expect(await requestOnce(url, filter, 3000)).toEqual({ events: [], eose: true })
  })
  it('cuts off a relay that floods', async () => {
    const url = await relay((sub) => Array.from({ length: 50 }, (_, n) => ['EVENT', sub, event(n)]))
    expect((await requestOnce(url, filter, 3000)).events).toHaveLength(4)
  })
  it('reports no answer when the relay refuses, hangs or is not there', async () => {
    const closed = await relay((sub) => [['CLOSED', sub, 'auth-required: no']])
    expect(await requestOnce(closed, filter, 3000)).toEqual({ events: [], eose: false })
    server!.close()
    const silent = await relay(() => [])
    expect(await requestOnce(silent, filter, 100)).toEqual({ events: [], eose: false })
    expect((await requestOnce('ws://127.0.0.1:1', filter, 3000)).eose).toBe(false)
    expect((await requestOnce('not a url', filter, 3000)).eose).toBe(false)
  })
})
