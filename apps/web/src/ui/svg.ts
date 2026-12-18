// Pure geometry helpers for small charts; no DOM.
export function sparkPath(values: number[], w: number, h: number, pad = 1): string {
  const pts = values.filter((v) => Number.isFinite(v))
  if (pts.length === 0) return ''
  if (pts.length === 1) return `M0 ${h / 2} L${w} ${h / 2}`
  const min = Math.min(...pts),
    max = Math.max(...pts),
    span = max - min || 1
  const step = w / (pts.length - 1)
  return pts
    .map(
      (v, i) =>
        `${i ? 'L' : 'M'}${(i * step).toFixed(1)} ${(pad + (h - 2 * pad) * (1 - (v - min) / span)).toFixed(1)}`,
    )
    .join(' ')
}
export type UptimeCell = 'up' | 'part' | 'down' | 'none'
export function uptimeCell(ratio: number | null | undefined): UptimeCell {
  if (ratio == null || !Number.isFinite(ratio)) return 'none'
  if (ratio >= 0.99) return 'up'
  if (ratio <= 0.5) return 'down'
  return 'part'
}

/** Consecutive days of the same status, merged (the continuous uptime bar): each run's status and day indices. */
export type UptimeRun = { status: UptimeCell; start: number; days: number[] }
export function uptimeRuns(days: readonly (number | null | undefined)[]): UptimeRun[] {
  const runs: UptimeRun[] = []
  days.forEach((d, i) => {
    const status = uptimeCell(d)
    const last = runs.at(-1)
    if (last && last.status === status) last.days.push(i)
    else runs.push({ status, start: i, days: [i] })
  })
  return runs
}

/** The mockups' sparkline geometry (js/charts.js › sparkline): 1 px inset, 2 px top/bottom, end point for the live cell. */
export function sparkGeom(
  values: number[],
  w: number,
  h: number,
): { d: string; end: [number, number] } | null {
  const vals = values.filter((v) => Number.isFinite(v))
  if (!vals.length) return null
  const min = Math.min(...vals),
    max = Math.max(...vals),
    span = max - min || 1
  const n = Math.max(1, vals.length - 1)
  const pts = vals.map((v, i): [number, number] => [
    (i / n) * (w - 3) + 1,
    h - 2 - ((v - min) / span) * (h - 4),
  ])
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ')
  return { d, end: pts[pts.length - 1]! }
}

/** mockups charts.js › lineChart: the trace and its area under it, scaled to min..max with 5 px of headroom. */
export function lineGeom(series: number[], w: number, h: number): { line: string; area: string } | null {
  if (series.length < 2) return null
  const min = Math.min(...series)
  const span = Math.max(...series) - min || 1
  const pts = series.map(
    (v, i) => [(i / (series.length - 1)) * w, h - ((v - min) / span) * (h - 10) - 5] as const,
  )
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ')
  return { line, area: `${line} L${w} ${h} L0 ${h} Z` }
}
