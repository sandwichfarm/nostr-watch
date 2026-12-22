// The whole `nw.presets.v1` document, validated against every table's fields, for prefs export/import.
import { COLUMNS, relayFields } from './fields.ts'
import { SPECS } from './others.ts'
import {
  RELAY_COLUMNS,
  RELAY_FILTERS,
  sanitizeSection,
  type FilterPreset,
  type ColumnPreset,
} from './presets.ts'

type Section = { filters: FilterPreset[]; columns: ColumnPreset[]; unpinned?: string[] }
export type PresetsDoc = Section & { v: 1; tables: Record<string, Section> }

/** Untrusted value (import file or storage) → a clean presets document, or undefined if unusable. */
export function sanitizePresetsDoc(raw: unknown): PresetsDoc | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const o = raw as { v?: unknown; tables?: unknown }
  if (o.v !== 1) return undefined
  const relays = sanitizeSection(
    raw,
    relayFields(),
    COLUMNS.map((c) => c.key),
    [...RELAY_FILTERS, ...RELAY_COLUMNS].map((p) => p.id),
    { filters: RELAY_FILTERS, columns: RELAY_COLUMNS },
  )
  const t = (o.tables && typeof o.tables === 'object' ? o.tables : {}) as Record<string, unknown>
  const tables: Record<string, Section> = {}
  for (const [id, make] of Object.entries(SPECS)) {
    if (!(id in t)) continue
    const spec = make()
    const sec = sanitizeSection(
      t[id],
      spec.fields as never,
      spec.columns.map((c) => c.key),
      [...spec.filters, ...spec.columnSets].map((p) => p.id),
      { filters: spec.filters, columns: spec.columnSets },
    )
    if (sec.filters.length || sec.columns.length || sec.unpinned) tables[id] = sec
  }
  return { v: 1, ...relays, tables }
}
