import { WebSocketServer, type WebSocket } from 'ws'
import type { RawEvent } from '../schema.ts'

type Filter = { kinds?: number[]; authors?: string[]; since?: number; until?: number; limit?: number }

const matches = (e: RawEvent, f: Filter) =>
  (!f.kinds || f.kinds.includes(e.kind)) &&
  (!f.authors || f.authors.includes(e.pubkey)) &&
  (f.since === undefined || e.created_at >= f.since) &&
  (f.until === undefined || e.created_at <= f.until)

/** Minimal in-process NIP-01 relay for tests: answers REQ from a fixed event list, then EOSE. */
export async function startMockRelay(events: RawEvent[], opts: { silent?: boolean } = {}) {
  const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 })
  await new Promise<void>((r) => wss.once('listening', () => r()))
  const reqs: Filter[][] = []
  wss.on('connection', (ws: WebSocket) => {
    ws.on('message', (data) => {
      let msg: unknown
      try {
        msg = JSON.parse(String(data))
      } catch {
        return
      }
      if (!Array.isArray(msg)) return
      if (msg[0] === 'NEG-OPEN') {
        if (opts.silent) return
        // no NIP-77 here: refuse the negotiation the way strfry does
        ws.send(JSON.stringify(['NEG-ERR', msg[1], 'error: negentropy disabled']))
        return
      }
      if (msg[0] === 'REQ') {
        const [, id, ...filters] = msg as [string, string, ...Filter[]]
        reqs.push(filters)
        if (opts.silent) return
        const sent = new Set<string>()
        for (const f of filters) {
          const hits = events
            .filter((e) => matches(e, f))
            .sort((a, b) => b.created_at - a.created_at)
            .slice(0, f.limit ?? Infinity)
          for (const e of hits) {
            if (sent.has(e.id)) continue
            sent.add(e.id)
            ws.send(JSON.stringify(['EVENT', id, e]))
          }
        }
        ws.send(JSON.stringify(['EOSE', id]))
      }
    })
  })
  const { port } = wss.address() as { port: number }
  return {
    url: `ws://127.0.0.1:${port}/`,
    reqs,
    close: () => new Promise<void>((r) => wss.close(() => r())),
  }
}
