// A minimal NIP-01 relay on 127.0.0.1 for e2e: answers REQ with EOSE, then pushes events the test publishes
// to every open subscription whose filter matches (kinds, #d, #C, since). Events are really signed (the app's
// store verifies them).
import { WebSocketServer, type WebSocket } from 'ws'
import { finalizeEvent, generateSecretKey, type NostrEvent } from 'applesauce-core/helpers'

// authors are not matched on purpose: specs push reports from the mock's own key to pages that ask for other monitors
type Filter = { kinds?: number[]; since?: number; '#d'?: string[]; '#C'?: string[] }
const matches = (f: Filter, e: NostrEvent) =>
  (!f.kinds || f.kinds.includes(e.kind)) &&
  (f.since === undefined || e.created_at >= f.since) &&
  (!f['#d'] || e.tags.some((t) => t[0] === 'd' && f['#d']!.includes(t[1]!))) &&
  (!f['#C'] || e.tags.some((t) => t[0] === 'C' && f['#C']!.includes(t[1]!)))

export type MockRelay = {
  url: string
  /** resolves once a client has an open subscription for `kind` */
  subscribed(kind: number, timeoutMs?: number): Promise<void>
  /** sign (with the mock monitor's key) and push a kind-30166 report for `relay` */
  push30166(relay: string, rtt: { open: number; read: number; write: number }, at: number): NostrEvent
  /** sign any event with `sk` (default: the mock monitor's key), store it and push it to matching subscriptions */
  publish(
    template: { kind: number; tags: string[][]; content?: string; created_at: number },
    sk?: Uint8Array,
  ): NostrEvent
  /** store an event that is already signed, for later matching REQs */
  store(event: NostrEvent): void
  close(): Promise<void>
}

/** a fresh secret key, for an event from another author */
export const newKey = (): Uint8Array => generateSecretKey()

export async function startMockRelay(): Promise<MockRelay> {
  const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 })
  await new Promise<void>((res) => wss.once('listening', () => res()))
  const port = (wss.address() as { port: number }).port
  const subs = new Map<WebSocket, Map<string, Filter[]>>()
  const waiters: { kind: number; done: () => void }[] = []
  const sk = generateSecretKey()
  // every pushed event, replayed to any later matching REQ (a relay stores events; a late subscriber still sees them)
  const stored: NostrEvent[] = []

  const wake = () => {
    for (const w of [...waiters]) {
      const open = [...subs.values()].some((m) =>
        [...m.values()].some((fs) => fs.some((f) => f.kinds?.includes(w.kind))),
      )
      if (open) {
        waiters.splice(waiters.indexOf(w), 1)
        w.done()
      }
    }
  }
  wss.on('connection', (ws) => {
    subs.set(ws, new Map())
    ws.on('close', () => subs.delete(ws))
    ws.on('message', (raw) => {
      let msg: unknown
      try {
        msg = JSON.parse(String(raw))
      } catch {
        return
      }
      if (!Array.isArray(msg)) return
      const [type, id, ...filters] = msg as [string, string, ...Filter[]]
      if (type === 'REQ') {
        subs.get(ws)!.set(id, filters)
        for (const e of stored)
          if (filters.some((f) => matches(f, e))) ws.send(JSON.stringify(['EVENT', id, e]))
        ws.send(JSON.stringify(['EOSE', id]))
        wake()
      } else if (type === 'CLOSE') subs.get(ws)!.delete(id)
    })
  })

  const publish: MockRelay['publish'] = (template, key = sk) => {
    const e = finalizeEvent({ content: '', ...template }, key)
    stored.push(e)
    for (const [ws, m] of subs)
      for (const [id, fs] of m) if (fs.some((f) => matches(f, e))) ws.send(JSON.stringify(['EVENT', id, e]))
    return e
  }

  return {
    url: `ws://127.0.0.1:${port}`,
    publish,
    store: (e) => void stored.push(e),
    subscribed: (kind, timeoutMs = 15_000) =>
      new Promise<void>((res, rej) => {
        const t = setTimeout(() => rej(new Error(`no subscription for kind ${kind}`)), timeoutMs)
        waiters.push({ kind, done: () => (clearTimeout(t), res()) })
        wake()
      }),
    push30166(relay, rtt, at) {
      const e = finalizeEvent(
        {
          kind: 30166,
          created_at: at,
          content: '',
          tags: [
            ['d', relay],
            ['rtt-open', String(rtt.open)],
            ['rtt-read', String(rtt.read)],
            ['rtt-write', String(rtt.write)],
          ],
        },
        sk,
      )
      stored.push(e)
      for (const [ws, m] of subs)
        for (const [id, fs] of m) if (fs.some((f) => matches(f, e))) ws.send(JSON.stringify(['EVENT', id, e]))
      return e
    },
    close: () =>
      new Promise<void>((res) => {
        for (const ws of subs.keys()) ws.terminate()
        wss.close(() => res())
      }),
  }
}
