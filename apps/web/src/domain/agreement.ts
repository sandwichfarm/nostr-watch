// Monitor agreement: how often one monitor's reports match the other monitors' reports of the same relays, fact by
// fact. The build tallies each fact per monitor (snapshot/agreement.ts); the page combines the facts the visitor
// chose (prefs › monitors.agreement). Pure: no DOM, no snapshot imports.

export type FactGroup = 'latency' | 'relay' | 'host'

export interface FactDef {
  key: string
  label: string
  group: FactGroup
  /** what a match means, for the breakdown's tooltips and the preferences description */
  hint: string
  /** counted unless the visitor turns it off */
  default: boolean
}

/** Open, read and write RTTs agree when they are within this share of the other monitors' median. */
export const RTT_TOLERANCE = 0.6

export const FACTS = [
  {
    key: 'open',
    label: 'open rtt',
    group: 'latency',
    hint: 'within 60% of the other monitors’ median',
    default: true,
  },
  {
    key: 'read',
    label: 'read rtt',
    group: 'latency',
    hint: 'within 60% of the other monitors’ median',
    default: true,
  },
  {
    key: 'write',
    label: 'write rtt',
    group: 'latency',
    hint: 'within 60% of the other monitors’ median',
    default: true,
  },
  { key: 'owner', label: 'owner', group: 'relay', hint: 'the same operator pubkey', default: true },
  { key: 'contact', label: 'contact', group: 'relay', hint: 'the same nip-11 contact', default: true },
  { key: 'nips', label: 'nips', group: 'relay', hint: 'the same set of supported nips', default: true },
  {
    key: 'restrictions',
    label: 'restrictions',
    group: 'relay',
    hint: 'the same auth, payment, pow and write requirements',
    default: true,
  },
  {
    key: 'limits',
    label: 'limits',
    group: 'relay',
    hint: 'the same nip-11 limitation values',
    default: true,
  },
  { key: 'fees', label: 'fees', group: 'relay', hint: 'the same nip-11 fees', default: true },
  { key: 'software', label: 'software', group: 'relay', hint: 'the same software', default: true },
  { key: 'version', label: 'version', group: 'relay', hint: 'the same software version', default: true },
  { key: 'topics', label: 'topics', group: 'relay', hint: 'the same topic tags', default: true },
  { key: 'languages', label: 'languages', group: 'relay', hint: 'the same language tags', default: true },
  {
    key: 'network',
    label: 'network',
    group: 'host',
    hint: 'the same network (clearnet, tor, i2p…)',
    default: true,
  },
  { key: 'isp', label: 'isp', group: 'host', hint: 'the same hosting provider', default: true },
  { key: 'asn', label: 'asn', group: 'host', hint: 'the same autonomous system', default: true },
  // anycast and CDN-fronted relays answer from a different place for each vantage point, so these differ honestly
  {
    key: 'ip',
    label: 'ip address',
    group: 'host',
    hint: 'the same resolved ipv4 (differs by vantage point behind a cdn)',
    default: false,
  },
  {
    key: 'country',
    label: 'country',
    group: 'host',
    hint: 'the same country (differs by vantage point behind a cdn)',
    default: false,
  },
] as const satisfies readonly FactDef[]

export type FactKey = (typeof FACTS)[number]['key']
export const FACT_KEYS: readonly FactKey[] = FACTS.map((f) => f.key)
export const DEFAULT_FACTS: FactKey[] = FACTS.filter((f) => f.default).map((f) => f.key)
export const FACT_GROUPS: readonly { id: FactGroup; label: string }[] = [
  { id: 'latency', label: 'latency' },
  { id: 'relay', label: 'relay info' },
  { id: 'host', label: 'host' },
]
export const isFact = (k: string): k is FactKey => (FACT_KEYS as readonly string[]).includes(k)

/** [agreed, compared]: of the relays where this monitor and at least one other reported the fact, how many matched. */
export type Tally = readonly [agreed: number, compared: number]
export type Tallies = Partial<Record<FactKey, Tally>>

/**
 * One score from the chosen facts: the mean of each fact's agreed / compared, so every chosen fact weighs the same
 * however many relays it was compared on. Facts never compared are left out; null when none of the chosen facts
 * was compared (shown as —, never as 0 or 1).
 */
export function combine(tallies: Tallies | null | undefined, chosen: readonly string[]): number | null {
  if (!tallies) return null
  let sum = 0
  let n = 0
  for (const k of chosen) {
    if (!isFact(k)) continue
    const t = tallies[k]
    if (!t || t[1] <= 0) continue
    sum += t[0] / t[1]
    n++
  }
  return n ? sum / n : null
}

/** 0.734 → "0.73"; null → "—". */
export const agreementLabel = (v: number | null): string => (v === null ? '—' : v.toFixed(2))

/** A fact value as compared: a number for RTTs, a canonical string for everything else. */
export type FactValue = number | string

function median(xs: readonly number[]): number {
  const s = [...xs].sort((a, b) => a - b)
  const mid = s.length >> 1
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2
}

/** Within RTT_TOLERANCE of the others' median (a 0 ms median compares against 1 ms). */
export function rttAgrees(own: number, others: readonly number[]): boolean {
  const m = median(others)
  return Math.abs(own - m) < RTT_TOLERANCE * Math.max(m, 1)
}

/** One of the others' most common values (every value tied for most common counts). */
export function valueAgrees(own: string, others: readonly string[]): boolean {
  const counts = new Map<string, number>()
  for (const v of others) counts.set(v, (counts.get(v) ?? 0) + 1)
  const top = Math.max(...counts.values())
  return counts.get(own) === top
}

/**
 * Does `own` agree with the other monitors' values of the same fact for the same relay? Undefined when there is
 * nothing to compare (no own value, or no other monitor reported it): absence never counts as agreement.
 */
export function agrees(
  fact: FactKey,
  own: FactValue | undefined,
  others: readonly (FactValue | undefined)[],
): boolean | undefined {
  if (own === undefined) return undefined
  const rest = others.filter((v): v is FactValue => v !== undefined && typeof v === typeof own)
  if (!rest.length) return undefined
  if (fact === 'open' || fact === 'read' || fact === 'write')
    return typeof own === 'number' ? rttAgrees(own, rest as number[]) : undefined
  return valueAgrees(String(own), rest.map(String))
}

/** Running per-monitor tallies, filled one relay at a time. */
export class AgreementTally {
  private by = new Map<string, Map<FactKey, [number, number]>>()

  /** Count `monitor`'s facts for one relay against `others` (the other monitors' facts for that relay). */
  add(
    monitor: string,
    own: Partial<Record<FactKey, FactValue>>,
    others: readonly Partial<Record<FactKey, FactValue>>[],
  ) {
    for (const fact of FACT_KEYS) {
      const ok = agrees(
        fact,
        own[fact],
        others.map((o) => o[fact]),
      )
      if (ok === undefined) continue
      const m = this.by.get(monitor) ?? new Map<FactKey, [number, number]>()
      const t = m.get(fact) ?? [0, 0]
      if (ok) t[0]++
      t[1]++
      m.set(fact, t)
      this.by.set(monitor, m)
    }
  }

  /** Every monitor in a relay's reports against the rest of them (each monitor's own value is left out). */
  addRelay(reports: readonly { monitor: string; facts: Partial<Record<FactKey, FactValue>> }[]) {
    for (const r of reports)
      this.add(
        r.monitor,
        r.facts,
        reports.filter((o) => o !== r).map((o) => o.facts),
      )
  }

  /** A monitor's tallies in FACTS order, only the facts it was compared on; undefined when none. */
  of(monitor: string): Record<string, [number, number]> | undefined {
    const m = this.by.get(monitor)
    if (!m?.size) return undefined
    return Object.fromEntries(
      FACT_KEYS.filter((k) => m.has(k)).map((k) => [k, [...m.get(k)!] as [number, number]]),
    )
  }
}
