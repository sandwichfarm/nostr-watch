import { existsSync, readFileSync } from 'node:fs'
import { MEDIA_DIR, mediaFor, readManifest, type MediaManifest } from '../snapshot/media.ts'
import type { SnapshotOperator, SnapshotRelay } from '../snapshot/schema.ts'

// The relay images the build copied (scripts/relay-media.ts), read once per build. Without a manifest (a test
// build, NW_RELAY_MEDIA=off, a first build offline) every relay keeps its identicon.
const ROOT = process.env.NW_APP_ROOT ?? process.cwd()
let cached: MediaManifest | undefined

export function mediaManifest(root: string = ROOT): MediaManifest {
  if (cached) return cached
  const p = `${root}/.cache/${MEDIA_DIR}/manifest.json`
  let raw: unknown = null
  try {
    raw = existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null
  } catch {
    raw = null
  }
  return (cached = readManifest(raw))
}

/** A relay's copied icon and banner as served paths ("/relay-media/…webp"), each absent when there is no copy. */
export const relayMediaOf = (r: Pick<SnapshotRelay, 'media'>) => mediaFor(r.media, mediaManifest())

/** An operator's copied profile picture as a served path, or null (no picture, or it could not be fetched). */
export const operatorAvatarOf = (o: Pick<SnapshotOperator, 'picture'>): string | null =>
  mediaFor({ icon: o.picture }, mediaManifest()).icon ?? null

/** Test hook. */
export function resetMediaCache() {
  cached = undefined
}
