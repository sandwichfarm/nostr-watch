// What a globe shows, independent of how it is drawn (WebGL or 2D canvas).

import type { LonLat } from '../geo.ts';

export interface GlobeParams {
  /** Degrees per second; 0 stops the spin. */
  rotation: number;
  /** Seconds a flashed point takes to fade out. */
  cooldown: number;
  /** Point size in CSS px. */
  pointSize: number;
  /** Atmosphere glow, 0–1. */
  glow: number;
  /** Graticule mesh. */
  mesh: boolean;
  /** Country borders and coasts. */
  borders: boolean;
  /** Seconds a projectile takes to land. */
  flight: number;
  /** How a report travels: an arc through the air, or a pulse along the fibre network (kit/globe/fibre.ts). */
  animation: Animation;
  /** A globe, or the same surface unrolled into a flat map (kit/globe/unroll.ts). */
  projection: Projection;
  /** 1 fits the globe or the whole map in the frame. */
  zoom: number;
}

export type Animation = 'projectile' | 'fibre';
export type Projection = 'globe' | 'flat';

/** What a globe is looking at: the place at its centre (degrees) and the zoom. */
export interface GlobeView {
  lon: number;
  lat: number;
  zoom: number;
}

export const DEFAULT_GLOBE: GlobeParams = { rotation: 2, cooldown: 20, pointSize: 3, glow: 0.7, mesh: true, borders: true, flight: 2.4, animation: 'projectile', projection: 'globe', zoom: 1 };

export interface GlobePoint {
  id: string;
  at: LonLat;
  color: string;
  /** ms timestamp it appeared (performance.now()); fades over `cooldown`. */
  born?: number;
  size?: number;
  /** 0–1 (default 0.9; a point that stays). */
  alpha?: number;
  /** Show a hex `color` exactly; without it the globe's points render hex colours darker. */
  exact?: boolean;
}

export interface Beacon {
  id: string;
  at: LonLat;
  selected?: boolean;
  /** Its colour, hex (default: the accent, or the warning colour when selected). */
  color?: string;
}

export interface Projectile {
  from: LonLat;
  to: LonLat;
  color: string;
  /** performance.now() it was fired */
  fired: number;
  duration: number;
  landed?: boolean;
  id?: string;
  onLand?: () => void;
  /** A fibre pulse: the surface path it rides out and back (ms `duration` for the round trip). */
  path?: SurfacePath;
}

export interface FireOptions {
  /** Ride this polyline of [lon, lat] on the surface, out and back, instead of an arc through the air. */
  path?: LonLat[];
  /** An id for where it lands: the point left there can be picked (default: none). */
  id?: string;
  /** ms: for a path, the whole round trip; default: the `flight` setting. */
  duration?: number;
}

/** A polyline on the sphere, sampled every ~0.6°, with the distance travelled at each point. */
export interface SurfacePath {
  points: [number, number, number][];
  /** cumulative great-circle length (radians) at each point; the last is the total */
  along: number[];
}

export interface Ring {
  at: LonLat;
  color: string;
  born: number;
}

export interface Globe {
  readonly kind: 'webgl' | '2d';
  setParams(params: Partial<GlobeParams>): void;
  /** A point that fades over the cooldown (a report coming in). */
  flash(point: GlobePoint): void;
  /** Points that stay (replaces the previous set). */
  setPoints(points: GlobePoint[]): void;
  setBeacons(beacons: Beacon[]): void;
  /**
   * A projectile on a great-circle arc; `onLand` when it hits. With `options.path`
   * a pulse rides that path on the surface out to `to` and back in
   * `options.duration` ms, and `onLand` is when it reaches `to`.
   */
  fire(from: LonLat, to: LonLat, color: string, onLand?: () => void, options?: FireOptions): void;
  /** The cable network drawn faintly under fibre pulses: polylines of [lon, lat]. */
  setNetwork(lines: LonLat[][]): void;
  /** Clicks on a beacon or, where there is none, a point (its id), or on nothing (null); and where in the window. */
  onPick(handler: (id: string | null, x: number, y: number) => void): void;
  /** What the pointer is over, as `onPick` would pick it, and where in the window; null when it leaves. */
  onHover(handler: (id: string | null, x: number, y: number) => void): void;
  /** Bring `at` to the centre, gliding there when `smooth` (at once under reduced motion). */
  focus(at: LonLat, smooth?: boolean): void;
  /** What it is looking at now. */
  view(): GlobeView;
  setView(view: Partial<GlobeView>): void;
  /** The user dragged or zoomed (heard when the drag ends, and on every zoom step). */
  onView(handler: (view: GlobeView) => void): void;
  /**
   * Where `at` is drawn now, in CSS px from the canvas's top left, and whether
   * it faces the viewer (false behind the globe). For overlays drawn above it.
   */
  screenOf(at: LonLat): { x: number; y: number; front: boolean };
  /** Zoom to `zoom` (clamped), keeping the place under `at` (CSS px in the canvas) still on the flat map; heard by `onView`. */
  zoomTo(zoom: number, at?: { x: number; y: number }): void;
  /** Move the view by CSS px (right and down positive); heard by `onView`. */
  panBy(dx: number, dy: number): void;
  /** Pause or resume the spin (the user can also drag). */
  setPaused(paused: boolean): void;
  dispose(): void;
}

/** Unit vector for [lon, lat] (three.js axes: y up, lon 0 facing +z). */
export function toVector([lon, lat]: LonLat): [number, number, number] {
  const l = (lon * Math.PI) / 180;
  const p = (lat * Math.PI) / 180;
  return [Math.cos(p) * Math.sin(l), Math.sin(p), Math.cos(p) * Math.cos(l)];
}

/**
 * Points along the great circle from `a` to `b`, lifted into an arc whose
 * height grows with the distance (capped): [x, y, z] at radius 1 + lift.
 */
export function arcPoints(a: LonLat, b: LonLat, segments = 48, height = 0.22): [number, number, number][] {
  const A = toVector(a);
  const B = toVector(b);
  const dot = Math.min(1, Math.max(-1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2]));
  const d = Math.acos(dot);
  const out: [number, number, number][] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    let v: number[];
    if (d < 1e-6) v = A;
    else {
      const s1 = Math.sin((1 - t) * d) / Math.sin(d);
      const s2 = Math.sin(t * d) / Math.sin(d);
      v = [A[0] * s1 + B[0] * s2, A[1] * s1 + B[1] * s2, A[2] * s1 + B[2] * s2];
    }
    // the lift grows with distance but is capped, so long arcs hug the globe instead of shooting off-canvas
    const r = 1 + Math.sin(Math.PI * t) * Math.min(d * height, 0.28);
    out.push([v[0] * r, v[1] * r, v[2] * r]);
  }
  return out;
}

/** Sample a [lon, lat] polyline along great circles, every `step` radians or closer, at `radius`. */
export function surfacePath(line: LonLat[], step = 0.01, radius = 1.003): SurfacePath {
  const points: [number, number, number][] = [];
  const along: number[] = [];
  if (line.length === 0) return { points, along };
  const first = toVector(line[0]);
  points.push(first.map((x) => x * radius) as [number, number, number]);
  along.push(0);
  let total = 0;
  for (let i = 1; i < line.length; i++) {
    const A = toVector(line[i - 1]);
    const B = toVector(line[i]);
    const d = Math.acos(Math.min(1, Math.max(-1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2])));
    if (d < 1e-9) continue;
    const n = Math.max(1, Math.ceil(d / step));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      const s1 = Math.sin((1 - t) * d) / Math.sin(d);
      const s2 = Math.sin(t * d) / Math.sin(d);
      points.push([(A[0] * s1 + B[0] * s2) * radius, (A[1] * s1 + B[1] * s2) * radius, (A[2] * s1 + B[2] * s2) * radius]);
      along.push(total + d * t);
    }
    total += d;
  }
  return { points, along };
}

/**
 * Where a round-trip pulse is at `t` (0–1 of its duration): the index of the
 * last path point reached, the head between it and the next, how much of the
 * path is lit, and whether it is on the way back. Paced by distance, not by
 * point count.
 */
export function pulseAt(path: SurfacePath, t: number): { index: number; head: [number, number, number]; lit: number; back: boolean } {
  const n = path.points.length;
  if (n === 0) return { index: 0, head: [0, 0, 0], lit: 0, back: false };
  const total = path.along[n - 1];
  const clamped = Math.min(1, Math.max(0, t));
  const back = clamped > 0.5;
  // out over the first half, back over the second
  const distance = total * (back ? 2 - clamped * 2 : clamped * 2);
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (path.along[mid] <= distance) lo = mid;
    else hi = mid - 1;
  }
  const next = Math.min(n - 1, lo + 1);
  const span = path.along[next] - path.along[lo];
  const f = span > 0 ? (distance - path.along[lo]) / span : 0;
  const [a, b] = [path.points[lo], path.points[next]];
  const head: [number, number, number] = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  return { index: lo, head, lit: back ? n : Math.min(n, lo + 2), back };
}

/** 0 at birth, 1 when it is gone. */
export function age(born: number | undefined, now: number, lifeMs: number): number {
  if (born === undefined) return 0;
  return Math.min(1, Math.max(0, (now - born) / Math.max(1, lifeMs)));
}

export function reducedMotion(): boolean {
  return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/** How near (px) a click must be to a beacon, and to a point. */
const REACH = { beacon: 14, point: 7 };

/** The beacon nearest (x, y), or the nearest point when no beacon is near; points without an id of their own (landings) are passed over. */
export function nearest(x: number, y: number, beacons: readonly Beacon[], points: readonly GlobePoint[], screenOf: (at: LonLat) => { x: number; y: number; front: boolean }): string | null {
  const search = (items: readonly { id: string; at: LonLat }[], reach: number) => {
    let best: string | null = null;
    let near = reach;
    for (const item of items) {
      if (!item.id) continue;
      const s = screenOf(item.at);
      const d = Math.hypot(s.x - x, s.y - y);
      if (s.front && d < near) [best, near] = [item.id, d];
    }
    return best;
  };
  return search(beacons, REACH.beacon) ?? search(points, REACH.point);
}
