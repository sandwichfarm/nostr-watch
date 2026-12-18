// The interactive flat map's geometry (mockups js/charts.js › map): an equirectangular world 360 × 180 world
// units wide, x = lon + 180 and y = 90 − lat. A view is a centre and a zoom factor `k` (1 = the whole world);
// the SVG's viewBox is the view's rectangle. Points are grouped on a grid whose cells halve at each zoom level,
// so groups split as the visitor zooms in. Points at the same place never split: they open as a list instead.

export const W = 360
export const H = 180
export const MAX_LEVEL = 6
export const MAX_K = 2 ** MAX_LEVEL
/** a grid cell at level 0, in world units (about 35 px on a 1200 px wide map) */
export const CELL = 10.5

export type XY = [number, number]
export type View = { cx: number; cy: number; k: number }
export const HOME: View = { cx: W / 2, cy: H / 2, k: 1 }

/** [lat, lon] → world units. */
export const project = ([lat, lon]: readonly [number, number]): XY => [lon + 180, 90 - lat]

/** A plausible [lat, lon] pair (snapshot rows are validated, but the map never trusts a NaN). */
export const isGeo = (g: unknown): g is [number, number] =>
  Array.isArray(g) &&
  g.length === 2 &&
  Number.isFinite(g[0]) &&
  Number.isFinite(g[1]) &&
  Math.abs(g[0]) <= 90 &&
  Math.abs(g[1]) <= 180

/** Keep the zoom in [1, MAX_K] and the view's rectangle inside the world. */
export function clampView(v: View): View {
  const k = Math.min(MAX_K, Math.max(1, Number.isFinite(v.k) ? v.k : 1))
  const hw = W / k / 2
  const hh = H / k / 2
  const cx = Math.min(W - hw, Math.max(hw, Number.isFinite(v.cx) ? v.cx : W / 2))
  const cy = Math.min(H - hh, Math.max(hh, Number.isFinite(v.cy) ? v.cy : H / 2))
  return { cx, cy, k }
}

/** The view's rectangle: [x, y, w, h] in world units. */
export function viewBox(v: View): [number, number, number, number] {
  const w = W / v.k
  const h = H / v.k
  return [v.cx - w / 2, v.cy - h / 2, w, h]
}

/** Zoom by `factor`, keeping the world point `at` (default: the centre) under the same spot on screen. */
export function zoomAt(v: View, factor: number, at: XY = [v.cx, v.cy]): View {
  const k = Math.min(MAX_K, Math.max(1, v.k * factor))
  const s = v.k / k
  return clampView({ cx: at[0] + (v.cx - at[0]) * s, cy: at[1] + (v.cy - at[1]) * s, k })
}

/** Pan by a fraction of the view's size (keyboard panning: ±0.25 per press). */
export const panBy = (v: View, fx: number, fy: number): View =>
  clampView({ ...v, cx: v.cx + (fx * W) / v.k, cy: v.cy + (fy * H) / v.k })

/** Centre on a point at zoom `k`. */
export const centreOn = ([x, y]: XY, k: number): View => clampView({ cx: x, cy: y, k })

/** The grouping level for a zoom: integer steps, so groups change at levels and not on every wheel tick. */
export const levelOf = (k: number): number =>
  Math.max(0, Math.min(MAX_LEVEL, Math.floor(Math.log2(k) + 0.25)))

/** Is a world point inside the view (with a margin in world units)? */
export function inView(v: View, [x, y]: XY, margin = 0): boolean {
  const [x0, y0, w, h] = viewBox(v)
  return x >= x0 - margin && x <= x0 + w + margin && y >= y0 - margin && y <= y0 + h + margin
}

export type MapPoint<T = unknown> = {
  /** unique and stable (a relay key or a monitor pubkey) */
  id: string
  xy: XY
  /** points of different kinds never group together (relays and monitors) */
  kind: string
  /** a live report arrived (relays) or the monitor is active (monitors) */
  seen: boolean
  data: T
}

export type Cluster<T = unknown> = {
  /** the single member's id, or `kind@level:gx:gy` */
  id: string
  kind: string
  xy: XY
  members: MapPoint<T>[]
  seen: number
  /** zooming in can separate the members (false when they all share one place, or at the deepest level) */
  splittable: boolean
}

const samePlace = (a: XY, b: XY) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6

/**
 * Group points on a grid whose cell is `base` (default CELL) / 2^level world units, then fold groups whose centres sit closer
 * than 0.8 of a cell (so the markers never overlap where a cluster straddles a cell edge). A group sits at its
 * members' mean; a lone point is its own group with the point's id. Groups come out in a stable paint order:
 * relays before monitors (so monitor squares draw on top), then by y, then x.
 */
export function clusterPoints<T>(
  points: readonly MapPoint<T>[],
  level: number,
  base: number = CELL,
): Cluster<T>[] {
  const lv = Math.max(0, Math.min(MAX_LEVEL, Math.floor(level)))
  const cell = base / 2 ** lv
  const cells = new Map<string, MapPoint<T>[]>()
  for (const p of points) {
    const key = `${p.kind}@${lv}:${Math.floor(p.xy[0] / cell)}:${Math.floor(p.xy[1] / cell)}`
    const list = cells.get(key)
    if (list) list.push(p)
    else cells.set(key, [p])
  }
  type G = { key: string; kind: string; members: MapPoint<T>[]; x: number; y: number }
  const mean = (g: G) => {
    g.x = g.members.reduce((a, m) => a + m.xy[0], 0) / g.members.length
    g.y = g.members.reduce((a, m) => a + m.xy[1], 0) / g.members.length
  }
  const groups: G[] = [...cells].map(([key, members]) => {
    const g = { key, kind: members[0].kind, members, x: 0, y: 0 }
    mean(g)
    return g
  })
  groups.sort((a, b) => b.members.length - a.members.length || a.key.localeCompare(b.key))
  const gap = cell * 0.8
  const gone = new Set<G>()
  for (const g of groups) {
    if (gone.has(g)) continue
    for (const o of groups) {
      if (o === g || gone.has(o) || o.kind !== g.kind) continue
      if (Math.max(Math.abs(o.x - g.x), Math.abs(o.y - g.y)) >= gap) continue
      g.members = [...g.members, ...o.members]
      gone.add(o)
      mean(g)
    }
  }
  const out: Cluster<T>[] = []
  for (const g of groups) {
    if (gone.has(g)) continue
    const members = g.members
    if (members.length === 1) {
      const p = members[0]
      out.push({ id: p.id, kind: p.kind, xy: p.xy, members, seen: p.seen ? 1 : 0, splittable: false })
      continue
    }
    const together = members.every((m) => samePlace(m.xy, members[0].xy))
    out.push({
      id: g.key,
      kind: g.kind,
      xy: [g.x, g.y],
      members,
      seen: members.filter((m) => m.seen).length,
      splittable: !together && lv < MAX_LEVEL,
    })
  }
  return out.sort((a, b) =>
    a.kind === b.kind
      ? a.xy[1] - b.xy[1] || a.xy[0] - b.xy[0]
      : a.kind === 'monitor'
        ? 1
        : b.kind === 'monitor'
          ? -1
          : a.kind < b.kind
            ? -1
            : 1,
  )
}

/** The zoom that opens a group: one level per step until its members fall into different cells. */
export function splitLevel<T>(c: Cluster<T>, from: number, base: number = CELL): number {
  for (let lv = from + 1; lv <= MAX_LEVEL; lv++) {
    const keys = new Set(
      c.members.map(
        (m) => `${Math.floor(m.xy[0] / (base / 2 ** lv))}:${Math.floor(m.xy[1] / (base / 2 ** lv))}`,
      ),
    )
    if (keys.size > 1) return lv
  }
  return MAX_LEVEL
}

/** The zoom factor that shows grouping level `lv` (the inverse of levelOf). */
export const kForLevel = (lv: number): number => Math.min(MAX_K, 2 ** Math.max(0, Math.min(MAX_LEVEL, lv)))

export type Dir = 'left' | 'right' | 'up' | 'down'

/**
 * The nearest candidate in a direction (keyboard navigation between markers): it must lie within 60° of the
 * direction; the score is the distance plus twice the sideways offset, so markers straight ahead win.
 */
export function nearestInDirection<C extends { id: string; xy: XY }>(
  from: XY,
  dir: Dir,
  candidates: readonly C[],
  exclude?: string,
): C | null {
  const [ux, uy] = dir === 'left' ? [-1, 0] : dir === 'right' ? [1, 0] : dir === 'up' ? [0, -1] : [0, 1]
  let best: C | null = null
  let score = Infinity
  for (const c of candidates) {
    if (c.id === exclude) continue
    const dx = c.xy[0] - from[0]
    const dy = c.xy[1] - from[1]
    const ahead = dx * ux + dy * uy
    if (ahead <= 1e-9) continue
    const side = Math.abs(dx * uy - dy * ux)
    if (side > ahead * Math.tan(Math.PI / 3)) continue
    const s = Math.hypot(dx, dy) + 2 * side
    if (s < score) {
      score = s
      best = c
    }
  }
  return best
}

/** Counts of a value over a group's members, largest first, ties in the order given. */
export function tally<T>(
  members: readonly MapPoint<T>[],
  of: (d: T) => string,
  order: readonly string[] = [],
): [string, number][] {
  const m = new Map<string, number>()
  for (const x of members) {
    const k = of(x.data)
    m.set(k, (m.get(k) ?? 0) + 1)
  }
  const rank = (k: string) => {
    const i = order.indexOf(k)
    return i < 0 ? order.length : i
  }
  return [...m].sort((a, b) => rank(a[0]) - rank(b[0]) || b[1] - a[1])
}

/** World coastline polylines ([lon, lat]) → SVG path data, breaking at the antimeridian (mockup's coast). */
export function coastPaths(lines: readonly (readonly (readonly [number, number])[])[]): string[] {
  const out: string[] = []
  for (const ln of lines) {
    let d = ''
    let prev: number | undefined
    for (const [lo, la] of ln) {
      if (!Number.isFinite(lo) || !Number.isFinite(la)) continue
      const jump = prev !== undefined && Math.abs(lo - prev) > 180
      d += `${!d || jump ? 'M' : 'L'}${(lo + 180).toFixed(2)} ${(90 - la).toFixed(2)}`
      prev = lo
    }
    if (d) out.push(d)
  }
  return out
}
