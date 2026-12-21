// Monitor agreement: how often one monitor's reports match the other monitors' reports of the same relays, fact by
// fact. The build keeps a small tally per fact and monitor (snapshot/agreement.ts); the page scores them with the
// visitor's settings (prefs › monitors.agreement*). Pure: no DOM, no snapshot imports.

export type FactGroup = 'latency' | 'relay' | 'host'

export interface FactDef {
  key: string
  label: string
  group: FactGroup
  /** what a match means, for the tooltips and the preferences description */
  hint: string
  /** counted unless the visitor turns it off */
  default: boolean
}

export const FACTS = [
  {
    key: 'open',
    label: 'open rtt',
    group: 'latency',
    hint: 'near the other monitors’ median',
    default: true,
  },
  {
    key: 'read',
    label: 'read rtt',
    group: 'latency',
    hint: 'near the other monitors’ median',
    default: true,
  },
  {
    key: 'write',
    label: 'write rtt',
    group: 'latency',
    hint: 'near the other monitors’ median',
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
export const factDef = (k: FactKey): FactDef => FACTS.find((f) => f.key === k)!
const isRtt = (k: FactKey) => k === 'open' || k === 'read' || k === 'write'

// ---- the score's settings (prefs › monitors.agreementWeigh, …Consensus, …Rtt) ----

/** fact: each chosen fact weighs the same; relay: each comparison does; weakest: the lowest chosen fact */
export const WEIGHS = ['fact', 'relay', 'weakest'] as const
export type Weigh = (typeof WEIGHS)[number]
/** majority: a value matches the other monitors' most common one; all: it matches every other monitor's */
export const CONSENSUS = ['majority', 'all'] as const
export type Consensus = (typeof CONSENSUS)[number]
/** an RTT agrees within ± this many percent of the other monitors' median */
export const RTT_TOLERANCES = ['10', '25', '50', '75', '100'] as const
export type RttTolerance = (typeof RTT_TOLERANCES)[number]

export interface ScoreSettings {
  facts: readonly string[]
  weigh: Weigh
  consensus: Consensus
  tolerance: RttTolerance
}
export const DEFAULT_SETTINGS: ScoreSettings = {
  facts: DEFAULT_FACTS,
  weigh: 'fact',
  consensus: 'majority',
  tolerance: '50',
}

// ---- what the build keeps ----

/**
 * The signed deviation of an RTT from the other monitors' median, in percent: bin i counts deviations below
 * RTT_EDGES[i] (and at or above the edge before it); the last bin counts everything at or above the last edge.
 * A deviation can't fall below −100% (an RTT is never negative).
 */
export const RTT_EDGES = [-75, -50, -25, -10, 10, 25, 50, 75, 100, 200] as const
export const RTT_BINS = RTT_EDGES.length + 1

/**
 * One fact's tally for one monitor. RTT facts: RTT_BINS counts of its deviation from the others' median. Other facts:
 * [matched the most common value, compared, matched every other monitor]. Relays where it or every other monitor
 * reported nothing are never counted.
 */
export type Tally = readonly number[]
export type Tallies = Partial<Record<FactKey, Tally>>

export const binOf = (deviationPct: number): number => {
  const i = RTT_EDGES.findIndex((e) => deviationPct < e)
  return i === -1 ? RTT_EDGES.length : i
}

/** [agreed, compared] for one fact under the settings; null when the tally is unusable or empty */
export function ratioOf(
  fact: FactKey,
  t: Tally | undefined,
  s: Pick<ScoreSettings, 'consensus' | 'tolerance'>,
) {
  if (!t) return null
  if (isRtt(fact)) {
    if (t.length !== RTT_BINS) return null
    const tol = Number(s.tolerance)
    let agreed = 0
    let compared = 0
    t.forEach((n, i) => {
      compared += n
      const lo = i === 0 ? -100 : RTT_EDGES[i - 1]!
      const hi = i === RTT_EDGES.length ? Infinity : RTT_EDGES[i]!
      if (lo >= -tol && hi <= tol) agreed += n
    })
    return compared ? ([agreed, compared] as const) : null
  }
  if (t.length < 2 || !t[1]) return null
  return [s.consensus === 'all' ? (t[2] ?? 0) : t[0]!, t[1]!] as const
}

/**
 * One score from the chosen facts, weighed as the visitor chose. Facts never compared are left out; null when none
 * of the chosen facts was compared (shown as —, never as 0 or 1).
 */
export function combine(
  tallies: Tallies | null | undefined,
  s: ScoreSettings = DEFAULT_SETTINGS,
): number | null {
  if (!tallies) return null
  const rs = s.facts
    .filter(isFact)
    .map((k) => ratioOf(k, tallies[k], s))
    .filter((r): r is readonly [number, number] => r !== null)
  if (!rs.length) return null
  if (s.weigh === 'relay') return rs.reduce((a, r) => a + r[0], 0) / rs.reduce((a, r) => a + r[1], 0)
  if (s.weigh === 'weakest') return Math.min(...rs.map((r) => r[0] / r[1]))
  return rs.reduce((a, r) => a + r[0] / r[1], 0) / rs.length
}

/** 0.734 → "0.73"; null → "—". */
export const agreementLabel = (v: number | null): string => (v === null ? '—' : v.toFixed(2))

// ---- the panel's view ----

export interface Peer {
  name: string
  tallies: Tallies
}
export interface FactRow {
  fact: FactKey
  label: string
  hint: string
  on: boolean
  /** this monitor's [agreed, compared]; null when it was never compared */
  own: readonly [number, number] | null
  /** the other monitors' shares, 0–1, for the strip */
  peers: { name: string; share: number }[]
}
export interface AgreementView {
  score: number | null
  /** facts where this monitor or another falls short: one strip row each, in FACTS order */
  rows: FactRow[]
  /** compared facts where every monitor matched every time */
  unanimous: FactRow[]
  /** facts never compared for this monitor */
  none: FactRow[]
}

/** The panel for one monitor among its peers, under the visitor's settings. */
export function agreementView(own: Tallies, peers: readonly Peer[], s: ScoreSettings): AgreementView {
  const view: AgreementView = { score: combine(own, s), rows: [], unanimous: [], none: [] }
  for (const f of FACTS) {
    const r = ratioOf(f.key, own[f.key], s)
    const shares = peers.flatMap((p) => {
      const pr = ratioOf(f.key, p.tallies[f.key], s)
      return pr ? [{ name: p.name, share: pr[0] / pr[1] }] : []
    })
    const row: FactRow = {
      fact: f.key,
      label: f.label,
      hint: f.hint,
      on: s.facts.includes(f.key),
      own: r ? [r[0], r[1]] : null,
      peers: shares,
    }
    if (!r) view.none.push(row)
    else if (r[0] === r[1] && shares.every((p) => p.share === 1)) view.unanimous.push(row)
    else view.rows.push(row)
  }
  return view
}

// ---- the build's comparison ----

/** A fact value as compared: a number for RTTs, a canonical string for everything else. */
export type FactValue = number | string

function median(xs: readonly number[]): number {
  const s = [...xs].sort((a, b) => a - b)
  const mid = s.length >> 1
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2
}

/** An RTT's signed deviation from the others' median, in percent (a 0 ms median compares against 1 ms). */
export const rttDeviation = (own: number, others: readonly number[]): number => {
  const m = median(others)
  return ((own - m) / Math.max(m, 1)) * 100
}

/** Within ± tolerance (percent) of the others' median. */
export const rttAgrees = (own: number, others: readonly number[], tolerancePct = 50): boolean =>
  Math.abs(rttDeviation(own, others)) < tolerancePct

/** [one of the others' most common values (ties count), every other monitor's value] */
export function valueAgrees(own: string, others: readonly string[]): [majority: boolean, all: boolean] {
  const counts = new Map<string, number>()
  for (const v of others) counts.set(v, (counts.get(v) ?? 0) + 1)
  const top = Math.max(...counts.values())
  return [counts.get(own) === top, counts.size === 1 && counts.has(own)]
}

const comparable = (own: FactValue | undefined, others: readonly (FactValue | undefined)[]) =>
  own === undefined ? [] : others.filter((v): v is FactValue => v !== undefined && typeof v === typeof own)

/** Running per-monitor tallies, filled one relay at a time. */
export class AgreementTally {
  private by = new Map<string, Map<FactKey, number[]>>()

  private slot(monitor: string, fact: FactKey): number[] {
    const m = this.by.get(monitor) ?? new Map<FactKey, number[]>()
    this.by.set(monitor, m)
    const t = m.get(fact) ?? (isRtt(fact) ? new Array<number>(RTT_BINS).fill(0) : [0, 0, 0])
    m.set(fact, t)
    return t
  }

  /** Count `monitor`'s facts for one relay against `others` (the other monitors' facts for that relay). */
  add(
    monitor: string,
    own: Partial<Record<FactKey, FactValue>>,
    others: readonly Partial<Record<FactKey, FactValue>>[],
  ) {
    for (const fact of FACT_KEYS) {
      const v = own[fact]
      const rest = comparable(
        v,
        others.map((o) => o[fact]),
      )
      if (v === undefined || !rest.length) continue
      const t = this.slot(monitor, fact)
      if (isRtt(fact)) {
        if (typeof v === 'number') t[binOf(rttDeviation(v, rest as number[]))]!++
        continue
      }
      const [majority, all] = valueAgrees(String(v), rest.map(String))
      if (majority) t[0]!++
      t[1]!++
      if (all) t[2]!++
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
  of(monitor: string): Record<string, number[]> | undefined {
    const m = this.by.get(monitor)
    if (!m?.size) return undefined
    return Object.fromEntries(FACT_KEYS.filter((k) => m.has(k)).map((k) => [k, [...m.get(k)!]]))
  }
}
