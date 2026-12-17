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
