import type { Operator, Relay, SoftwareFamily } from './types'

/** Software family slug: lower-case, `[a-z0-9-]` only (safe in URLs and as a CSS class). */
export function softwareSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/^git\+/, '')
    .replace(/^https?:\/\/(www\.)?github\.com\//, '')
    .replace(/\.git$/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
}

export function groupSoftware(relays: Relay[]): SoftwareFamily[] {
  const by = new Map<string, SoftwareFamily>()
  for (const r of relays) {
    if (!r.software) continue
    const slug = softwareSlug(r.software)
    if (!slug) continue
    const fam = by.get(slug) ?? { slug, name: r.software, relays: [], versions: {} }
    fam.relays.push(r.url)
    if (r.version) fam.versions[r.version] = (fam.versions[r.version] ?? 0) + 1
    by.set(slug, fam)
  }
  return [...by.values()].sort((a, b) => b.relays.length - a.relays.length || a.slug.localeCompare(b.slug))
}

export const PUBKEY_RE = /^[0-9a-f]{64}$/

export function groupOperators(relays: Relay[], names: Record<string, string> = {}): Operator[] {
  const by = new Map<string, Operator>()
  for (const r of relays) {
    if (!r.operator || !PUBKEY_RE.test(r.operator)) continue
    const op = by.get(r.operator) ?? { pubkey: r.operator, name: names[r.operator], relays: [] }
    op.relays.push(r.url)
    by.set(r.operator, op)
  }
  return [...by.values()].sort(
    (a, b) => b.relays.length - a.relays.length || a.pubkey.localeCompare(b.pubkey),
  )
}

const BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz'

/** Geohash → centre lat/lon, or null for an invalid hash. */
export function decodeGeohash(hash: string): { lat: number; lon: number } | null {
  if (!hash || !/^[0-9b-hjkmnp-z]+$/.test(hash)) return null
  let even = true
  const lat = [-90, 90]
  const lon = [-180, 180]
  for (const c of hash) {
    const v = BASE32.indexOf(c)
    for (let bit = 4; bit >= 0; bit--) {
      const range = even ? lon : lat
      const mid = (range[0]! + range[1]!) / 2
      if ((v >> bit) & 1) range[0] = mid
      else range[1] = mid
      even = !even
    }
  }
  return { lat: (lat[0]! + lat[1]!) / 2, lon: (lon[0]! + lon[1]!) / 2 }
}
