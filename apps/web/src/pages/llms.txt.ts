import type { APIRoute } from 'astro'
import { getSnapshot } from '../data/snapshot.ts'
import { config } from '../config/index.ts'

export const GET: APIRoute = () => {
  const s = getSnapshot()
  const site = config.site.url.replace(/\/+$/, '')
  const body = `# ${config.site.name}

> Nostr relay monitoring from NIP-66 monitors: uptime, latency, software, operators. Every page has a Markdown twin (index.md) and a JSON twin (data.json) at the same path. Free to read; no keys.

Snapshot: ${new Date(s.meta.snapshotAt * 1000).toISOString()} · ${s.network.relays} relays observed, ${s.network.online} online, ${s.network.monitors} monitors.

## Sections
- [Relays](${site}/relays/index.md): every observed relay; JSON at ${site}/relays/data.json
- [Monitors](${site}/monitors/index.md): NIP-66 monitors and their cadence
- [Operators](${site}/operators/index.md): who runs relays
- [Software](${site}/software/index.md): relay implementations and versions

## Per relay
- ${site}/relays/<wss|ws>/<host>/index.md and data.json; sub-pages checks/, info/, audit/, geo/ have twins too.

## Live data
- NIP-66 kinds 30166 (relay discovery) and 10166 (monitor announcements) on ${config.sources.nip66.relays.join(', ')}
`
  return new Response(body, { headers: { 'content-type': 'text/plain; charset=utf-8' } })
}
