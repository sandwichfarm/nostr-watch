// Pure geometry and aggregates for the relays page's cards and charts views (mockups js/pages/relays.js and
// js/charts.js › histogram, shareBar, hbars). No DOM: the island renders what these return.
import { num, type NumMode } from '../domain/format.ts'
import type { RelayRow } from './row.ts'

/** Whole-number formatting with thousands separators (mockups js/core.js › fmtN). */
export const fmtN = (n: number | null | undefined, mode: NumMode = 'en'): string =>
  n == null || !Number.isFinite(n) ? '—' : num(n, mode)

export function median(values: number[]): number | null {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b)
  if (!v.length) return null
  const m = v.length >> 1
  return v.length % 2 ? v[m]! : Math.round((v[m - 1]! + v[m]!) / 2)
}

export type HistBar = { x: number; y: number; w: number; h: number; hi: boolean }
export type Histogram = { w: number; hgt: number; bars: HistBar[]; ticks: { x: number; label: string }[] }

/** Binned distribution (js/charts.js › histogram): `bins` equal bins over [0, max], the highlight's bin lit. */
export function histogram(
  values: number[],
  {
    bins = 24,
    w = 600,
    hgt = 140,
    max,
    highlight,
  }: { bins?: number; w?: number; hgt?: number; max?: number; highlight?: number | null } = {},
): Histogram {
  const lo = 0
  const hi = max ?? (values.length ? Math.max(...values) : 1)
  const counts = Array<number>(bins).fill(0)
  for (const v of values)
    counts[Math.max(0, Math.min(bins - 1, Math.floor(((v - lo) / (hi - lo || 1)) * bins)))]!++
  const cm = Math.max(1, ...counts)
  const bw = w / bins
  const bars = counts.map((c, i) => {
    const bh = (c / cm) * hgt
    const isHi =
      highlight != null && highlight >= (i * (hi - lo)) / bins && highlight < ((i + 1) * (hi - lo)) / bins
    return { x: i * bw + 1, y: hgt - bh, w: bw - 2, h: bh, hi: isHi }
  })
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => ({
    x: Math.min(w - 30, t * w),
    label: `${fmtN(lo + t * (hi - lo))}${t === 1 ? '+' : ''}`,
  }))
  return { w, hgt, bars, ticks }
}

/** The share bar's colours, in order (js/charts.js › SHARE_COLORS). */
export const SHARE_COLORS = [
  'var(--primary)',
  'var(--live)',
  'color-mix(in srgb, var(--primary) 55%, var(--bg))',
  'var(--net-tor)',
  'var(--warn)',
  'var(--net-i2p)',
  'var(--net-loki)',
  'var(--faint)',
]

export type Part = { label: string; value: number }

/** Counts of a key over rows, largest first (ties by label). */
export function countBy<R>(rows: R[], key: (r: R) => string | string[] | null | undefined): Part[] {
  const c = new Map<string, number>()
  for (const r of rows) {
    const k = key(r)
    for (const v of Array.isArray(k) ? k : k == null ? [] : [k]) c.set(v, (c.get(v) ?? 0) + 1)
  }
  return [...c.entries()]
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label))
}

/** Software share: the top six families plus "other" (js/pages/relays.js › charts). */
export function softwareShare(rows: RelayRow[]): Part[] {
  const parts = countBy(rows, (r) => r.software.family ?? 'unknown')
  const top = parts.slice(0, 6)
  top.push({ label: 'other', value: parts.slice(6).reduce((a, p) => a + p.value, 0) })
  return top
}

export const pct = (value: number, total: number): string => `${((value / (total || 1)) * 100).toFixed(1)}%`

/** The fastest relays by open RTT, with each bar's width relative to the slowest of them (min 4 %). */
export function fastest(rows: RelayRow[], n = 8): { row: RelayRow; width: number }[] {
  const top = rows
    .filter((r) => r.rtt.open != null && r.rtt.open > 0)
    .sort((a, b) => a.rtt.open! - b.rtt.open!)
    .slice(0, n)
  const last = top.at(-1)?.rtt.open ?? 1
  return top.map((row) => ({ row, width: Math.max(4, (row.rtt.open! / last) * 100) }))
}

/** Horizontal bars (js/charts.js › hbars): each value's width as a share of the largest. */
export function hbars(parts: Part[]): (Part & { width: number })[] {
  const max = Math.max(0, ...parts.map((p) => p.value)) || 1
  return parts.map((p) => ({ ...p, width: (p.value / max) * 100 }))
}
