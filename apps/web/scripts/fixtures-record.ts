// Record REST and CVM contract fixtures from a running rstate (never hand-written).
//   pnpm --filter @nostrwatch/web fixtures:record -- --target local
// Env: NW_SOURCES__REST__BASE (default http://127.0.0.1:3000), NW_SOURCES__CVM__PUBKEY,
//      NW_SOURCES__CVM__RELAYS (comma-separated). Responses are normalised: keys sorted, volatile
//      timestamps zeroed, arrays of rows sorted by relayUrl/pubkey, so diffs stay reviewable.
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const out = join(here, '..', 'fixtures')
const args = process.argv.slice(2)
const target = args[args.indexOf('--target') + 1] ?? 'local'
const LIMIT = 25

const VOLATILE = new Set(['updated_at', 'lastUpdated', 'timestamp', 'uptime'])
export function normalise(v: unknown): unknown {
  if (Array.isArray(v)) {
    const rows = v.map(normalise)
    const key = (r: unknown) =>
      String((r as Record<string, unknown>)?.relayUrl ?? (r as Record<string, unknown>)?.pubkey ?? '')
    return rows.every((r) => key(r)) ? rows.sort((a, b) => (key(a) < key(b) ? -1 : 1)) : rows
  }
  if (v && typeof v === 'object')
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((k) => [k, VOLATILE.has(k) ? 0 : normalise((v as Record<string, unknown>)[k])]),
    )
  return v
}

const write = (dir: string, name: string, body: unknown) => {
  mkdirSync(join(out, dir), { recursive: true })
  writeFileSync(join(out, dir, name), JSON.stringify(normalise(body), null, 2) + '\n')
  console.log(`wrote fixtures/${dir}/${name}`)
}

async function recordRest(base: string) {
  const get = async (p: string) => {
    const r = await fetch(base + p, { redirect: 'error', credentials: 'omit' })
    if (r.status === 402) throw new Error(`${p}: 402 payment required (target ${target})`)
    if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`)
    return r.json()
  }
  const list = (await get(`/relays/detailed?limit=${LIMIT}`)) as { relays: { relayUrl: string }[] }
  write('rest', 'relays-detailed.json', list)
  const first = list.relays[0]?.relayUrl
  if (first)
    write('rest', 'relay-state.json', await get(`/relays/state?relayUrl=${encodeURIComponent(first)}`))
  write('rest', 'monitors.json', await get(`/monitors?limit=${LIMIT}`))
  return first
}

async function recordCvm(pubkey: string, relays: string[], relayUrl?: string) {
  // @contextvm/mcp-sdk is a dependency of the SDK, resolved from the SDK's own location.
  const req = createRequire(fileURLToPath(import.meta.resolve('@contextvm/sdk/transport')))
  const { Client } = (await import(req.resolve('@contextvm/mcp-sdk/client'))) as {
    Client: new (i: { name: string; version: string }) => {
      connect(t: unknown): Promise<void>
      callTool(r: { name: string; arguments: Record<string, unknown> }): Promise<unknown>
      close(): Promise<void>
    }
  }
  const { NostrClientTransport } = await import('@contextvm/sdk/transport')
  const { PrivateKeySigner } = await import('@contextvm/sdk/signer')
  const { ApplesauceRelayPool } = await import('@contextvm/sdk/relay')
  const client = new Client({ name: 'nostr.watch-fixtures', version: '0' })
  await client.connect(
    new NostrClientTransport({
      serverPubkey: pubkey,
      signer: new PrivateKeySigner(),
      relayHandler: new ApplesauceRelayPool(relays),
    }),
  )
  const call = (name: string, a: Record<string, unknown>) => client.callTool({ name, arguments: a })
  write('cvm', 'relays-list-detailed.json', await call('relays/list/detailed', { limit: LIMIT }))
  if (relayUrl) write('cvm', 'relays-state.json', await call('relays/state', { relayUrl }))
  write('cvm', 'monitors-list.json', await call('monitors/list', { limit: LIMIT }))
  await client.close()
}

const base =
  process.env.NW_SOURCES__REST__BASE ??
  (target === 'local' ? 'http://127.0.0.1:3000' : 'https://api.nostr.watch/v2')
const first = await recordRest(base)
const pk = process.env.NW_SOURCES__CVM__PUBKEY
const relays = (process.env.NW_SOURCES__CVM__RELAYS ?? '').split(',').filter(Boolean)
if (pk && relays.length) await recordCvm(pk, relays, first)
else console.log('skipped CVM (set NW_SOURCES__CVM__PUBKEY and NW_SOURCES__CVM__RELAYS)')
process.exit(0)
