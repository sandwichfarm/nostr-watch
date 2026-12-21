/**
 * Summaries for relay pages that have no NIP-11 description: `pnpm relay-blurbs [--dry-run] [--limit N]`.
 * Optional and offline: the build never calls a model. It reads .cache/relay-blurbs.json when present and falls back to
 * the measured-facts description (seo/copy.ts › relayCopy) when not.
 *
 * Each relay due for one (none yet, or older than REFRESH_S: a month) gets a single sentence written from slow-changing
 * structured facts only (software, country, network, access, notable NIPs, limits). Operator-written text (name,
 * description) never enters the prompt, so a relay can't steer its own meta tag; state and latency change too
 * fast for a monthly summary. Requests go through the Message Batches API (half price).
 * Credentials: `ant auth login` or ANTHROPIC_API_KEY.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BLURB_REFRESH_S, blurbFacts, cleanBlurb, readBlurbs } from '../src/seo/blurbs.ts'
import type { SnapshotRelay } from '../src/snapshot/schema.ts'

const web = fileURLToPath(new URL('../', import.meta.url))
const out = join(web, '.cache', 'relay-blurbs.json')
const args = process.argv.slice(2)
const dry = args.includes('--dry-run')
const limit = Number(args[args.indexOf('--limit') + 1]) || Infinity

const snap = JSON.parse(readFileSync(join(web, '.cache', 'snapshot.json'), 'utf8')) as {
  relays: SnapshotRelay[]
}
const doc = readBlurbs(existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : null)
const now = Math.floor(Date.now() / 1000)
const due = snap.relays
  .filter((r) => !r.description?.trim())
  .filter((r) => !doc.blurbs[r.url] || now - doc.blurbs[r.url]!.at >= BLURB_REFRESH_S)
  .slice(0, limit)

const SYSTEM = `You write the meta description for one page of nostr.watch, a site that monitors nostr relays.
Write one plain sentence of 110 to 150 characters describing the relay from the facts given, for someone searching for a relay to use.
Name the relay's host exactly as given. Use only the facts given: do not guess at purpose, audience, reliability or anything not stated.
No quotes, no emoji, no marketing words, no trailing whitespace. Reply with the sentence only.`

if (dry) {
  for (const r of due.slice(0, 5)) console.log(`${r.url}\n${blurbFacts(r)}\n`)
  console.log(`relay-blurbs: ${due.length} relays due (dry run, nothing sent)`)
  process.exit(0)
}
if (!due.length) {
  console.log('relay-blurbs: every relay is current')
  process.exit(0)
}

const { default: Anthropic } = await import('@anthropic-ai/sdk')
const client = new Anthropic()
// custom_id must be short and plain: index into `due`
const batch = await client.messages.batches.create({
  requests: due.map((r, i) => ({
    custom_id: `r${i}`,
    params: {
      model: 'claude-opus-5-5',
      max_tokens: 2000,
      output_config: { effort: 'low' },
      system: SYSTEM,
      messages: [{ role: 'user' as const, content: blurbFacts(r) }],
    },
  })),
})
console.log(`relay-blurbs: batch ${batch.id} with ${due.length} requests`)
let b = batch
while (b.processing_status !== 'ended') {
  await new Promise((res) => setTimeout(res, 30_000))
  b = await client.messages.batches.retrieve(batch.id)
  console.log(`relay-blurbs: ${b.processing_status}, ${b.request_counts.processing} processing`)
}
let ok = 0
let bad = 0
for await (const res of await client.messages.batches.results(batch.id)) {
  const r = due[Number(res.custom_id.slice(1))]
  if (!r || res.result.type !== 'succeeded' || res.result.message.stop_reason !== 'end_turn') {
    bad++
    continue
  }
  const text = res.result.message.content.flatMap((c) => (c.type === 'text' ? [c.text] : [])).join(' ')
  const blurb = cleanBlurb(text, r.host)
  if (blurb) {
    doc.blurbs[r.url] = { at: now, text: blurb }
    ok++
  } else bad++
}
mkdirSync(join(web, '.cache'), { recursive: true })
writeFileSync(out, JSON.stringify(doc, null, 1))
console.log(`relay-blurbs: ${ok} written, ${bad} rejected or failed`)
