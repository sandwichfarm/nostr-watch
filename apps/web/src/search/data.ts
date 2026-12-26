// The site search's data (/search.json): every relay, operator and software family, and how they relate. Rows are
// tuples, because the file is fetched whole the first time a visitor uses the search.

export const SEARCH_DATA_VERSION = 1 as const

/** 0 online, 1 stale, 2 offline */
export const RELAY_STATES = ['online', 'stale', 'offline'] as const
export type RelayStateName = (typeof RELAY_STATES)[number]

/** [url, NIP-11 name, software index or -1, operator index or -1, country code, state, supported NIPs] */
export type RelayRow = [string, string | null, number, number, string | null, number, number[]]
/** [hex pubkey, npub, profile name, NIP-05] */
export type OperatorRow = [string, string, string | null, string | null]
/** [family, page slug] */
export type SoftwareRow = [string, string]

export interface SearchData {
  v: typeof SEARCH_DATA_VERSION
  relays: RelayRow[]
  operators: OperatorRow[]
  software: SoftwareRow[]
}

const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max
const optStr = (v: unknown, max: number): string | null => (str(v, max) && v ? v : null)
const index = (v: unknown, n: number): number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < n ? v : -1

/**
 * The fetched file, checked row by row: a row that isn't what the search expects is dropped, so nothing from the
 * file reaches a link or the page unchecked. Null when it isn't a search file at all.
 */
export function toSearchData(input: unknown): SearchData | null {
  if (!input || typeof input !== 'object') return null
  const raw = input as Record<string, unknown>
  if (raw.v !== SEARCH_DATA_VERSION) return null
  const rows = (v: unknown): unknown[][] => (Array.isArray(v) ? v.filter((r) => Array.isArray(r)) : [])

  // Dropping a row would shift the indexes the relays point at, so an unusable operator or family keeps its place
  // as a blank row that nothing links to.
  const operators: OperatorRow[] = rows(raw.operators).map((r) =>
    str(r[0], 64) && /^[0-9a-f]{64}$/.test(r[0]) && str(r[1], 63) && /^npub1[a-z0-9]{58}$/.test(r[1])
      ? [r[0], r[1], optStr(r[2], 200), optStr(r[3], 200)]
      : ['', '', null, null],
  )
  const software: SoftwareRow[] = rows(raw.software).map((r) =>
    str(r[0], 200) && r[0] && str(r[1], 200) && /^[a-z0-9-]+$/.test(r[1]) ? [r[0], r[1]] : ['', ''],
  )
  const relays: RelayRow[] = []
  for (const r of rows(raw.relays)) {
    if (!str(r[0], 512) || !/^wss?:\/\//.test(r[0])) continue
    const sw = index(r[2], software.length)
    const op = index(r[3], operators.length)
    relays.push([
      r[0],
      optStr(r[1], 200),
      sw >= 0 && software[sw]![0] ? sw : -1,
      op >= 0 && operators[op]![0] ? op : -1,
      str(r[4], 2) && /^[A-Za-z]{2}$/.test(r[4]) ? r[4].toUpperCase() : null,
      index(r[5], RELAY_STATES.length) >= 0 ? (r[5] as number) : 2,
      Array.isArray(r[6]) ? r[6].filter((n): n is number => Number.isInteger(n) && n >= 0).slice(0, 200) : [],
    ])
  }
  return { v: SEARCH_DATA_VERSION, relays, operators, software }
}
