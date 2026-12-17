// Pure helpers behind the preferences UI and the status-bar source popover (one shared prefs store).
import { REGISTRY, type PrefDef } from '../../prefs/index.ts'

export const GROUP_ORDER = [
  'appearance',
  'motion',
  'sources',
  'monitors',
  'table',
  'storage',
  'privacy',
] as const
export type Group = (typeof GROUP_ORDER)[number]

/** Registry entries grouped in display order; empty groups are dropped. */
export function groupedRegistry(defs: readonly PrefDef[] = REGISTRY as readonly PrefDef[]) {
  return GROUP_ORDER.map((group) => ({ group, defs: defs.filter((d) => d.group === group) })).filter(
    (g) => g.defs.length,
  )
}

/** Move an item one step up (-1) or down (+1); out-of-range moves return a copy unchanged. */
export function moveItem<T>(list: readonly T[], index: number, dir: -1 | 1): T[] {
  const next = [...list]
  const to = index + dir
  if (index < 0 || index >= next.length || to < 0 || to >= next.length) return next
  ;[next[index], next[to]] = [next[to], next[index]]
  return next
}

/** Toggle membership, keeping the canonical option order. Never empties a list marked `required`. */
export function toggleItem(
  list: readonly string[],
  value: string,
  options: readonly string[],
  required = false,
): string[] {
  const has = list.includes(value)
  if (has && required && list.length === 1) return [...list]
  const set = new Set(has ? list.filter((v) => v !== value) : [...list, value])
  return options.filter((o) => set.has(o))
}

export const SOURCE_LABEL: Record<string, string> = { nip66: 'NIP-66', rest: 'API', cvm: 'CVM' }
export const sourceLabel = (s: string) => SOURCE_LABEL[s] ?? s

/** Human label for an enum option value ('refined-graphite' → 'refined graphite'). */
export const optionLabel = (v: string) => v.replace(/-/g, ' ')

/** File name for an exported preferences file, dated (UTC). */
export const exportFileName = (now = new Date()) =>
  `nostr-watch-preferences-${now.toISOString().slice(0, 10)}.json`

export type ImportResult = { applied: string[]; rejected: string[] }
export function importSummary(r: ImportResult): string {
  if (!r.applied.length && !r.rejected.length) return 'nothing to import'
  const a = r.applied.length ? `applied ${r.applied.length}` : 'applied none'
  return r.rejected.length ? `${a}; ignored ${r.rejected.length} (${r.rejected.slice(0, 3).join(', ')})` : a
}
