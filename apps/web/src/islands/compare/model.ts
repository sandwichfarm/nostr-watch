// The comparison's pure parts: which relays a /compare/ address names, the address for a set of relays, and what
// differs between them. Relay addresses go through the relay-path codec and are never shown as they were typed.
import { isBlockedRelay, normalizeRelayUrl, relayPath } from '../../domain/relay-path.ts'
import { relayKey } from '../../sources/contract.ts'
import type { RelayRow } from '../../table/row.ts'

export const MAX_COMPARE = 4

export type Asked = { urls: string[]; invalid: number; blocked: number; over: number }

/** One `r` value (`wss/host/path`, or a relay url) as a canonical relay url, or why not. */
export function relayOf(raw: string): { url: string } | { error: 'invalid' | 'blocked' } {
  const m = /^(wss?)\/(?!\/)(.+)$/i.exec(raw)
  const url = normalizeRelayUrl(m ? `${m[1]}://${m[2]}` : raw)
  if (!url) return { error: 'invalid' }
  return isBlockedRelay(url) ? { error: 'blocked' } : { url }
}

/** The relays a query names: canonical, without duplicates, at most MAX_COMPARE. What was left out is only counted. */
export function parseCompare(search: string): Asked {
  const out: Asked = { urls: [], invalid: 0, blocked: 0, over: 0 }
  const seen = new Set<string>()
  for (const raw of new URLSearchParams(search).getAll('r').slice(0, 64)) {
    const r = relayOf(raw)
    if ('error' in r) {
      out[r.error]++
      continue
    }
    const key = relayKey(r.url)
    if (seen.has(key)) continue
    seen.add(key)
    if (out.urls.length < MAX_COMPARE) out.urls.push(r.url)
    else out.over++
  }
  return out
}

/** `r=wss/relay.damus.io&r=wss/nos.lol`: built by hand, since the codec leaves only characters a query may hold as is. */
const relayQuery = (urls: readonly string[]): string =>
  urls
    .flatMap((u) => {
      const p = isBlockedRelay(u) ? null : relayPath(u)
      return p ? [`r=${p.slice('/relays/'.length, -1)}`] : []
    })
    .join('&')

/** The comparison of these relays, or null when fewer than two of them can be compared. */
export function compareHref(urls: readonly string[]): string | null {
  const q = relayQuery(urls.slice(0, MAX_COMPARE))
  return q.includes('&') ? `/compare/?${q}` : null
}

/** The current query with its relays replaced; every other parameter stays. */
export function withRelays(search: string, urls: readonly string[]): string {
  const rest = new URLSearchParams(search)
  rest.delete('r')
  const q = [relayQuery(urls), rest.toString()].filter(Boolean).join('&')
  return q ? `?${q}` : ''
}

export type TypedRelay = { url: string } | { error: 'invalid' | 'blocked' | 'empty' }

/**
 * What a visitor typed in the add field: a listed relay's host, an address (`wss://` is assumed), else the first
 * listed relay that matches.
 */
export function typedRelay(typed: string, listed: readonly Pick<RelayRow, 'url' | 'host'>[]): TypedRelay {
  const t = typed.trim().toLowerCase()
  if (!t) return { error: 'empty' }
  const hit =
    listed.find((r) => r.host === t) ?? (/[.:/]/.test(t) ? undefined : listed.find((r) => r.host.includes(t)))
  return relayOf(hit ? hit.url : /^wss?:?\//.test(t) ? t : `wss://${t}`)
}

export type Diff = 'same' | 'differs' | null

/** Known values only: a value nobody reported is not a difference. Null when there is nothing to compare. */
export function diffOf(values: readonly (string | null)[]): Diff {
  const known = values.filter((v): v is string => v != null)
  if (known.length < 2) return null
  return new Set(known).size === 1 ? 'same' : 'differs'
}

/** The index of the single best value, or -1 (a tie has none). */
export function bestOf(values: readonly (number | null)[], want: 'min' | 'max'): number {
  const known = values.filter((v): v is number => v != null)
  if (known.length < 2) return -1
  const best = want === 'min' ? Math.min(...known) : Math.max(...known)
  return known.filter((v) => v === best).length === 1 ? values.indexOf(best) : -1
}

export type NipSplit = { shared: number[]; has: number[]; lacks: number[] }

/** Per relay: the nips every relay with a list has, the others it has, and the others it lacks. Null: no list. */
export function splitNips(lists: readonly (readonly number[] | null)[]): (NipSplit | null)[] {
  const known = lists.filter((l): l is readonly number[] => !!l?.length)
  const all = [...new Set(known.flat())].sort((a, b) => a - b)
  const shared = known.length > 1 ? all.filter((n) => known.every((l) => l.includes(n))) : []
  const rest = all.filter((n) => !shared.includes(n))
  return lists.map((l) =>
    l?.length
      ? { shared, has: rest.filter((n) => l.includes(n)), lacks: rest.filter((n) => !l.includes(n)) }
      : null,
  )
}

/** A relay's open readings from its longest series. */
export type Readings = { points: number[]; hours: number }

/** The longest usable series of an untrusted `rttSeries`, or null. */
export function readingsOf(raw: unknown): Readings | null {
  let best: Readings | null = null
  for (const s of Array.isArray(raw) ? raw.slice(0, 64) : []) {
    const { points, step } = (s ?? {}) as { points?: unknown; step?: unknown }
    if (!Array.isArray(points) || typeof step !== 'number' || !(step > 0)) continue
    const ok = points
      .slice(0, 1000)
      .filter((p): p is number => typeof p === 'number' && Number.isFinite(p) && p >= 0)
    if (ok.length > 1 && ok.length > (best?.points.length ?? 0))
      best = { points: ok, hours: Math.max(1, Math.round((points.length * step) / 3600)) }
  }
  return best
}

/** A trace from 0 to `max` ms in a w × h box, so traces drawn with the same `max` can be compared by eye. */
export function tracePath(points: readonly number[], max: number, w: number, h: number): string {
  const y = (v: number) => h - 1 - (Math.min(v, max) / (max || 1)) * (h - 2)
  return points
    .map((v, i) => `${i ? 'L' : 'M'}${((i / (points.length - 1)) * w).toFixed(1)} ${y(v).toFixed(1)}`)
    .join('')
}

/** One row of text values. */
export type CompareField = {
  key: string
  label: string
  get: (r: RelayRow) => string | null
}
export const TEXT_FIELDS: CompareField[] = [
  { key: 'software', label: 'software', get: (r) => r.software.family },
  { key: 'version', label: 'version', get: (r) => r.software.version },
]
/**
 * The access column as the table shows it: what the relay requires (supporting nip-42 is not requiring it). Unknown
 * where no monitor reported a requirement, a nip list or a nip-11 document.
 */
export const accessOf = (r: RelayRow): string | null => {
  if (r.requirements.payment) return 'paid'
  if (r.requirements.auth) return 'auth'
  return r.nips.length || r.info?.nip11 ? 'open' : null
}
export const PLACE_FIELDS: CompareField[] = [
  { key: 'country', label: 'country', get: (r) => r.country ?? r.cc },
  { key: 'operator', label: 'operator', get: (r) => r.operator ?? null },
  { key: 'access', label: 'access', get: accessOf },
]

// ---- the table's selection, kept on its history entry so Back finds it ----
const KEY = 'nwSelected'

export function keepSelection(urls: readonly string[]): void {
  history.replaceState({ ...history.state, [KEY]: [...urls] }, '')
}

/** The selection this history entry was left with, once: clearing it and coming back later must not revive it. */
export function takeSelection(known: readonly Pick<RelayRow, 'url'>[]): string[] {
  const state = typeof history === 'undefined' ? null : (history.state as Record<string, unknown> | null)
  const kept = state?.[KEY]
  if (!Array.isArray(kept)) return []
  const { [KEY]: _, ...rest } = state!
  history.replaceState(rest, '')
  const urls = new Set(known.map((r) => r.url))
  return kept.filter((u): u is string => typeof u === 'string' && urls.has(u)).slice(0, MAX_COMPARE)
}
