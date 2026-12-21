import { npubEncode } from 'applesauce-core/helpers'
import { relayPath } from '../domain/relay-path.ts'
import type {
  Snapshot,
  SnapshotMonitor,
  SnapshotOperator,
  SnapshotRelay,
  SnapshotSoftware,
} from '../snapshot/schema.ts'

/** Relay sub-pages (r2 #15). '' is the overview. */
export const RELAY_TABS = [
  { sub: '', label: 'overview' },
  { sub: 'checks', label: 'checks' },
  { sub: 'info', label: 'info' },
  { sub: 'audit', label: 'audit' },
  { sub: 'geo', label: 'geo' },
  { sub: 'updates', label: 'updates' },
] as const
export type RelayTab = (typeof RELAY_TABS)[number]['sub']
/** The audit and updates pages are filled in the visitor's browser, so they are noindex and not in the sitemap. */
export const isIndexedTab = (sub: RelayTab): boolean => sub !== 'audit' && sub !== 'updates'

export const npub = (hex: string): string => npubEncode(hex)

/** An operator's display label (mockups js/core.js › opName): its name, else a short npub ("npub1xlqsg…x9xy"). */
export function operatorLabel(pk: string, name?: string | null): string {
  if (name) return name
  const n = npub(pk)
  return `${n.slice(0, 10)}…${n.slice(-4)}`
}

/** URL-safe slug for a software family; stable across builds. */
export function softwareSlug(family: string): string {
  const s = family
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return s || 'unknown'
}

/** Relays that get prerendered pages: snapshot order (most observed first), capped by config. */
export function pagedRelays(snap: Snapshot, max: number): SnapshotRelay[] {
  return snap.relays.filter((r) => relayPath(r.url) !== null).slice(0, max)
}

/** `[proto]` + `[...slug]` params for a relay page. */
export function relayParams(r: SnapshotRelay, sub: RelayTab): { proto: string; slug: string } {
  const path = relayPath(r.url, sub)!
  const rest = path.replace(/^\/relays\/wss?\//, '').replace(/\/$/, '')
  return { proto: r.proto, slug: rest }
}

export const monitorPath = (m: SnapshotMonitor | string) =>
  `/monitors/${npub(typeof m === 'string' ? m : m.pubkey)}/`
export const operatorPath = (o: SnapshotOperator | string) =>
  `/operators/${npub(typeof o === 'string' ? o : o.pubkey)}/`
export const softwarePath = (s: SnapshotSoftware | string) =>
  `/software/${softwareSlug(typeof s === 'string' ? s : s.family)}/`

/** Twin paths for an HTML route path ("/x/" → "/x/index.md", "/x/data.json"). */
export const twins = (path: string) => ({ md: `${path}index.md`, json: `${path}data.json` })
