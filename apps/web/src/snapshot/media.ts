// Relay icons and banners, and operators' profile pictures (copied as icons), on the site
// (scripts/relay-media.ts). Pages never load a relay's own image URL:
// the build fetches it once, re-encodes it as a small WebP (raster only, so an operator's SVG never runs under our
// origin) and serves it from /relay-media/. Visitors don't reach operators' servers, and the policy can keep
// images same-origin. This module is the pure part: names, sizes, the manifest and when to fetch again.

export const MEDIA_DIR = 'relay-media'
export type MediaKind = 'icon' | 'banner'

/** Output sizes: icons square, banners at the social-card ratio so one copy serves the page and og:image. */
export const MEDIA_SIZE: Record<MediaKind, { width: number; height: number; quality: number }> = {
  icon: { width: 128, height: 128, quality: 80 },
  banner: { width: 1200, height: 630, quality: 70 },
}
/** Fetch limits: bytes, decoded pixels, time. */
export const MEDIA_LIMITS = { bytes: 5 * 1024 * 1024, pixels: 40_000_000, timeoutMs: 8000, redirects: 3 }
/** A copy is fetched again after a month; a failure is retried after a week. */
export const REFRESH_S = 30 * 86400
export const RETRY_S = 7 * 86400

/** One source URL's outcome: the copy's file name, or the time it failed. */
export type MediaEntry = { at: number; file?: string; error?: string }
export type MediaManifest = { v: 1; sources: Record<string, MediaEntry> }

/** The served path a page uses for a copy. A strict shape, so a row from data.json can only name a copy. */
export const MEDIA_PATH = /^\/relay-media\/[0-9a-f]{16}-(?:icon|banner)\.webp$/

/** The copy's file name: a hash of the source URL and the kind, so a changed image under a new URL is new. */
export async function mediaFile(source: string, kind: MediaKind): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${kind}\n${source}`))
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 16)}-${kind}.webp`
}

/** Whether a source needs fetching now: never tried, a copy older than a month, or a failure older than a week. */
export function due(entry: MediaEntry | undefined, now: number): boolean {
  if (!entry) return true
  return now - entry.at >= (entry.file ? REFRESH_S : RETRY_S)
}

export function readManifest(raw: unknown): MediaManifest {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const src =
    o.v === 1 && o.sources && typeof o.sources === 'object' ? (o.sources as Record<string, unknown>) : {}
  const sources: Record<string, MediaEntry> = {}
  for (const [k, v] of Object.entries(src)) {
    if (!v || typeof v !== 'object') continue
    const e = v as Record<string, unknown>
    if (typeof e.at !== 'number') continue
    const file = typeof e.file === 'string' && MEDIA_PATH.test(`/${MEDIA_DIR}/${e.file}`) ? e.file : undefined
    sources[k] = {
      at: e.at,
      ...(file ? { file } : {}),
      ...(typeof e.error === 'string' ? { error: e.error } : {}),
    }
  }
  return { v: 1, sources }
}

/** A relay's copies as served paths, from its NIP-11 media and the manifest. */
export function mediaFor(
  media: { icon?: string; banner?: string } | undefined,
  manifest: MediaManifest,
): { icon?: string; banner?: string } {
  const out: { icon?: string; banner?: string } = {}
  for (const kind of ['icon', 'banner'] as const) {
    const src = media?.[kind]
    const file = src ? manifest.sources[sourceKey(kind, src)]?.file : undefined
    if (file) out[kind] = `/${MEDIA_DIR}/${file}`
  }
  return out
}

/** The manifest key of a source: the same URL can be one relay's icon and another's banner. */
export const sourceKey = (kind: MediaKind, url: string) => `${kind} ${url}`

const V4_PRIVATE: [number, number][] = [
  [0x00000000, 8], // 0/8
  [0x0a000000, 8], // 10/8
  [0x64400000, 10], // 100.64/10
  [0x7f000000, 8], // 127/8
  [0xa9fe0000, 16], // 169.254/16
  [0xac100000, 12], // 172.16/12
  [0xc0000000, 24], // 192.0.0/24
  [0xc0a80000, 16], // 192.168/16
  [0xc6120000, 15], // 198.18/15
  [0xe0000000, 3], // multicast and reserved
]
/** An address the build must never fetch from: loopback, private, link-local, CGNAT, multicast, reserved. */
export function privateAddress(ip: string): boolean {
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(ip)
  if (m) {
    const n = ((+m[1]! << 24) | (+m[2]! << 16) | (+m[3]! << 8) | +m[4]!) >>> 0
    return V4_PRIVATE.some(([base, bits]) => n >>> (32 - bits) === base >>> (32 - bits))
  }
  const v6 = ip.toLowerCase()
  if (v6.startsWith('::ffff:')) return privateAddress(v6.slice(7))
  return v6 === '::' || v6 === '::1' || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6) || v6.startsWith('ff')
}

// names that belong to a machine or a local network, never to the public web
const LOCAL_NAME =
  /(?:^|\.)(?:localhost|local|localdomain|internal|intranet|lan|home|corp|private|arpa|test|invalid|onion|i2p)$/

/**
 * Whether the build may fetch from `host`, given the addresses it resolved to: every one must be public.
 *
 * `syntheticDns` (NW_SYNTHETIC_DNS=on) is for a build whose resolver answers every name with a placeholder from
 * 198.18.0.0/15. Those answers are then accepted for a public-looking name only: an IP address written in the URL,
 * a local name and every other private range stay refused. The placeholder hides the real address, so whatever
 * resolves the name for real has to refuse private destinations itself.
 */
export function publicTarget(host: string, addresses: string[], syntheticDns = false): boolean {
  let name: string
  try {
    // the URL parser turns every spelling of an IPv4 address (decimal, hex, short) into the dotted form
    const h = host.replace(/^\[|\]$/g, '')
    name = new URL(`https://${h.includes(':') ? `[${h}]` : h}`).hostname.replace(/^\[|\]$/g, '')
  } catch {
    return false
  }
  name = name.replace(/\.$/, '')
  const literal = name.includes(':') || /^\d+(?:\.\d+){3}$/.test(name)
  if (literal && privateAddress(name)) return false
  const placeholders = syntheticDns && !literal && name.includes('.') && !LOCAL_NAME.test(name)
  return (
    addresses.length > 0 &&
    addresses.every((a) => !privateAddress(a) || (placeholders && /^198\.1[89]\.\d+\.\d+$/.test(a)))
  )
}
