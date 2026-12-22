/**
 * Copies relay icons and banners, and operators' profile pictures, into the site: `node --experimental-strip-types scripts/relay-media.ts`
 * (`pnpm build` runs it after the snapshot). Reads .cache/snapshot.json, fetches each image that is
 * due (src/snapshot/media.ts › due), re-encodes it as WebP with sharp and keeps it in .cache/relay-media/, then
 * mirrors the copies to public/relay-media/. Never fails the build: a relay or operator whose image can't be fetched keeps its
 * identicon. NW_SYNTHETIC_DNS=on: the resolver answers with placeholder addresses (› publicTarget). Off under NW_PROFILE=test and with NW_RELAY_MEDIA=off (no network).
 */
import { lookup } from 'node:dns/promises'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  MEDIA_DIR,
  MEDIA_LIMITS,
  MEDIA_SIZE,
  due,
  mediaFile,
  publicTarget,
  readManifest,
  sourceKey,
  type MediaKind,
} from '../src/snapshot/media.ts'

const web = fileURLToPath(new URL('../', import.meta.url))
const cache = join(web, '.cache', MEDIA_DIR)
const manifestPath = join(cache, 'manifest.json')
const out = join(web, 'public', MEDIA_DIR)

if (process.env.NW_PROFILE === 'test' || process.env.NW_RELAY_MEDIA === 'off') {
  console.log('relay-media: skipped')
  process.exit(0)
}
const snapPath = join(web, '.cache', 'snapshot.json')
if (!existsSync(snapPath)) {
  console.log('relay-media: no snapshot, skipped')
  process.exit(0)
}

const { default: sharp } = await import('sharp')
sharp.cache(false)
sharp.concurrency(2)

type Relay = { media?: { icon?: string; banner?: string } }
const snap = JSON.parse(readFileSync(snapPath, 'utf8')) as {
  relays: Relay[]
  operators?: { picture?: string }[]
}
mkdirSync(cache, { recursive: true })
const manifest = readManifest(
  existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : null,
)
const now = Math.floor(Date.now() / 1000)

const wanted = new Map<string, { kind: MediaKind; url: string }>()
for (const r of snap.relays)
  for (const kind of ['icon', 'banner'] as const) {
    const url = r.media?.[kind]
    if (url) wanted.set(sourceKey(kind, url), { kind, url })
  }
// an operator's profile picture is copied as an icon: the same square, the same served path
for (const { picture } of snap.operators ?? [])
  if (picture) wanted.set(sourceKey('icon', picture), { kind: 'icon', url: picture })

/** One GET that refuses private addresses, follows at most a few redirects (each one checked) and caps bytes. */
async function fetchImage(url: string): Promise<Buffer> {
  let target = url
  for (let hop = 0; hop <= MEDIA_LIMITS.redirects; hop++) {
    const u = new URL(target)
    if (!/^https?:$/.test(u.protocol)) throw new Error('scheme')
    if (/\.(onion|i2p|local|internal)$/i.test(u.hostname)) throw new Error('unreachable network')
    const addrs = await lookup(u.hostname.replace(/^\[|\]$/g, ''), { all: true })
    const found = addrs.map((a) => a.address)
    if (!publicTarget(u.hostname, found, process.env.NW_SYNTHETIC_DNS === 'on'))
      throw new Error('private address')
    const res = await fetch(target, {
      redirect: 'manual',
      signal: AbortSignal.timeout(MEDIA_LIMITS.timeoutMs),
      headers: { accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif,image/*;q=0.5' },
    })
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location')
      if (!loc) throw new Error(`redirect ${res.status}`)
      target = new URL(loc, target).toString()
      continue
    }
    if (!res.ok || !res.body) throw new Error(`http ${res.status}`)
    if (Number(res.headers.get('content-length') ?? 0) > MEDIA_LIMITS.bytes) throw new Error('too large')
    const chunks: Uint8Array[] = []
    let n = 0
    for await (const c of res.body as unknown as AsyncIterable<Uint8Array>) {
      n += c.length
      if (n > MEDIA_LIMITS.bytes) throw new Error('too large')
      chunks.push(c)
    }
    return Buffer.concat(chunks)
  }
  throw new Error('too many redirects')
}

async function copy(kind: MediaKind, url: string): Promise<string> {
  const bytes = await fetchImage(url)
  const img = sharp(bytes, { limitInputPixels: MEDIA_LIMITS.pixels, animated: false, failOn: 'error' })
  const meta = await img.metadata()
  // raster only: an SVG (or anything sharp would hand to a vector renderer) is refused, never rasterised
  if (!meta.format || !['jpeg', 'png', 'webp', 'gif', 'avif', 'heif', 'tiff'].includes(meta.format))
    throw new Error(`format ${meta.format ?? 'unknown'}`)
  const size = MEDIA_SIZE[kind]
  const file = await mediaFile(url, kind)
  await img
    .rotate()
    .resize(size.width, size.height, { fit: 'cover', position: kind === 'icon' ? 'centre' : 'attention' })
    .webp({ quality: size.quality, effort: 4 })
    .toFile(join(cache, file))
  return file
}

/** a copy the manifest names but the cache lost (a cleared .cache): fetch it again whatever its age */
const lost = (k: string) => {
  const f = manifest.sources[k]?.file
  return !!f && !existsSync(join(cache, f))
}
const todo = [...wanted].filter(([k]) => due(manifest.sources[k], now) || lost(k))
let ok = 0
let failed = 0
const queue = [...todo]
await Promise.all(
  Array.from({ length: 16 }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [key, { kind, url }] = next
      try {
        manifest.sources[key] = { at: now, file: await copy(kind, url) }
        ok++
      } catch (e) {
        // keep a working copy from an earlier run rather than lose the image to one bad fetch
        const prev = manifest.sources[key]
        manifest.sources[key] = prev?.file
          ? { ...prev, at: now - (30 * 86400 - 86400) } // try again tomorrow
          : { at: now, error: String(e instanceof Error ? e.message : e).slice(0, 80) }
        failed++
      }
    }
  }),
)

// forget sources no relay or operator names any more, and their files
for (const k of Object.keys(manifest.sources)) if (!wanted.has(k)) delete manifest.sources[k]
const keep = new Set(Object.values(manifest.sources).flatMap((e) => (e.file ? [e.file] : [])))
for (const f of readdirSync(cache)) if (f.endsWith('.webp') && !keep.has(f)) rmSync(join(cache, f))
writeFileSync(manifestPath, JSON.stringify(manifest))

// the served copies: exactly the kept files
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
for (const f of keep) if (existsSync(join(cache, f))) copyFileSync(join(cache, f), join(out, f))
console.log(
  `relay-media: ${keep.size} copies served; fetched ${ok}, failed ${failed}, ${wanted.size - todo.length} still fresh`,
)
