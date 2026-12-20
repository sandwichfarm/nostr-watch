import { searchQuery } from './engine.ts'
import { evalNode, isGroup, type FieldLike, type Node } from './query.ts'
import type { FilterPreset } from './presets.ts'
import type { RelayRow } from './row.ts'

export const relaySearch = (r: RelayRow) =>
  `${r.host} ${r.name ?? ''} ${r.software.family ?? ''} ${r.cc ?? ''}`

/** Applying a preset replaces the filter and keeps the search. Count all the chips in one
 * unsorted pass. Live updates replace changed rows, so reuse the other rows' matches.
 * A relative-time rule can change its verdict even when the row is unchanged. */
export function createPresetCounter(presets: FilterPreset[], fields: Record<string, FieldLike<RelayRow>>) {
  const relative = (n: Node): boolean => (isGroup(n) ? n.items.some(relative) : fields[n.f]?.type === 'date')
  const fixed: number[] = []
  const timed: number[] = []
  presets.forEach((p, i) => (relative(p.filter) ? timed : fixed).push(i))
  const matches = new WeakMap<RelayRow, number[]>()
  return (rows: readonly RelayRow[], search = '') => {
    const q = searchQuery(search)
    const totals = presets.map(() => 0)
    for (const row of rows) {
      if (q && !relaySearch(row).toLowerCase().includes(q)) continue
      let hit = matches.get(row)
      if (!hit) {
        hit = fixed.filter((i) => evalNode(presets[i]!.filter, row, fields))
        matches.set(row, hit)
      }
      for (const i of hit) totals[i]!++
      for (const i of timed) if (evalNode(presets[i]!.filter, row, fields)) totals[i]!++
    }
    return new Map(presets.map((p, i) => [p.id, totals[i]!]))
  }
}
