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
}

export const DEFAULT_GLOBE: GlobeParams = { rotation: 2, cooldown: 20, pointSize: 3, glow: 0.7, mesh: true, borders: true, flight: 2.4 };

export interface GlobePoint {
  id: string;
  at: LonLat;
  color: string;
  /** ms timestamp it appeared (performance.now()); fades over `cooldown`. */
  born?: number;
  size?: number;
}

export interface Beacon {
  id: string;
  at: LonLat;
  selected?: boolean;
}

export interface Projectile {
  from: LonLat;
  to: LonLat;
  color: string;
  /** performance.now() it was fired */
  fired: number;
  duration: number;
  landed?: boolean;
  onLand?: () => void;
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
  /** A projectile on a great-circle arc; `onLand` when it hits. */
  fire(from: LonLat, to: LonLat, color: string, onLand?: () => void): void;
  /** Clicks on a beacon (its id) or on nothing (null). */
  onPick(handler: (id: string | null) => void): void;
  /** Turn the globe so `at` faces the viewer. */
  focus(at: LonLat): void;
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

/** 0 at birth, 1 when it is gone. */
export function age(born: number | undefined, now: number, lifeMs: number): number {
  if (born === undefined) return 0;
  return Math.min(1, Math.max(0, (now - born) / Math.max(1, lifeMs)));
}

export function reducedMotion(): boolean {
  return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}
