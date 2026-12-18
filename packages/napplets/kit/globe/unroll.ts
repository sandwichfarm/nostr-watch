// The globe and the flat map are one surface. Its curvature `k` goes from 1 (the
// unit sphere) to 0 (a 2π × π sheet): meridians and parallels are bent less and
// less, at constant length along the equator and the central meridian, so the
// globe opens at the back and unrolls into the equirectangular map (plate
// carrée), the projection a sphere's own longitude/latitude grid lies flat in.
//
// The map repeats east and west without end. So does the sheet on its way there:
// it is drawn as far round as it goes (`reach`), so it stays closed behind the
// globe and no edge opens in it. Flat, the map covers the frame (`cover`).
//
// Places are [longitude from the view's centre, latitude, radius], in radians.
// webgl.ts runs the same equations in its vertex shader (UNROLL_GLSL).

import type { LonLat } from '../geo.ts';

export type Vec3 = [number, number, number];

const TAU = Math.PI * 2;
const RAD = Math.PI / 180;
/** Curvature never reaches 0 (it divides); at flatness 1 the sheet is laid exactly flat instead. */
export const MIN_CURVATURE = 1e-3;

export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 6;

/** Worlds drawn either side of the middle one. */
export const REPEATS = 1;
/** How high above the flat map things lie, at most: an arc's lift would move it off the place it passes, and off the map's other end. */
const FLAT_LIFT = 0.004;

/** An angle (radians) brought into [-π, π). */
export function turn(a: number): number {
  return a - TAU * Math.floor((a + Math.PI) / TAU);
}

/** How far east and west of the centre (radians) the surface goes: once round, or the repeats there are. */
export function reach(flatness: number): number {
  return Math.min((2 * REPEATS + 1) * Math.PI, Math.PI / Math.max(MIN_CURVATURE, 1 - flatness));
}

/** Every longitude within `limit` of the centre where `lon` (from the centre) is drawn. */
export function repeats(lon: number, limit: number): number[] {
  const out: number[] = [];
  for (let l = lon - TAU * Math.floor((lon + limit) / TAU); l <= limit; l += TAU) out.push(l);
  return out;
}

/** Pixels per radian at which the flat map just covers a frame: pole to pole or once round, whichever is larger. */
export function cover(width: number, height: number): number {
  return Math.max(width / TAU, height / Math.PI, 1e-6);
}

/** How far (degrees) from the equator the flat map's centre may be before a pole comes inside the frame. */
export function panLimit(width: number, height: number, zoom: number): number {
  return Math.max(0, 90 - height / 2 / (cover(width, height) * zoom) / RAD);
}

/** The share of `cover` at which a 2:1 box as wide as the world would be whole in the frame. */
export function contain(width: number, height: number): number {
  return Math.min(width / 2 / Math.max(1, height), (2 * height) / Math.max(1, width));
}

export interface Placed {
  at: Vec3;
  /** Unit normal: which way the surface faces there. */
  normal: Vec3;
}

/** Where (lon, lat) at radius `r` is when the surface is `flatness` unrolled (0 globe, 1 map). */
export function unroll(lon: number, lat: number, r: number, flatness: number): Placed {
  const lift = (r - 1) * (1 - flatness) + Math.min(r - 1, FLAT_LIFT) * flatness;
  if (flatness >= 1) return { at: [lon, lat, 1 + lift], normal: [0, 0, 1] };
  const k = Math.max(MIN_CURVATURE, 1 - flatness);
  const a = lon * k;
  const b = lat * k;
  const bend = (x: number) => (2 * Math.sin(x / 2) ** 2) / k;
  const rho = 1 - bend(b);
  const normal: Vec3 = [Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)];
  return {
    at: [(Math.sin(a) / k) * rho + normal[0] * lift, Math.sin(b) / k + normal[1] * lift, rho - rho * bend(a) + normal[2] * lift],
    normal,
  };
}

export const UNROLL_GLSL = /* glsl */ `
  uniform float flatness;
  uniform float centre;
  float turn(float a) { return a - 6.283185307179586 * floor((a + 3.141592653589793) / 6.283185307179586); }
  // each world is an instance: the middle one, then those east and west of it
  float repeat() { return gl_InstanceID == 0 ? 0.0 : 6.283185307179586 * float((gl_InstanceID + 1) / 2) * (gl_InstanceID % 2 == 1 ? 1.0 : -1.0); }
  float reach() { return min(${((2 * REPEATS + 1) * Math.PI).toFixed(6)}, 3.141592653589793 / max(${MIN_CURVATURE}, 1.0 - flatness)); }
  vec3 unroll(vec3 place) {
    float lift = (place.z - 1.0) * (1.0 - flatness) + min(place.z - 1.0, ${FLAT_LIFT}) * flatness;
    if (flatness >= 1.0) return vec3(place.xy, 1.0 + lift);
    float k = max(${MIN_CURVATURE}, 1.0 - flatness);
    float a = place.x * k;
    float b = place.y * k;
    float sa = sin(a * 0.5);
    float sb = sin(b * 0.5);
    float rho = 1.0 - 2.0 * sb * sb / k;
    vec3 n = vec3(sin(a) * cos(b), sin(b), cos(a) * cos(b));
    return vec3(sin(a) / k * rho, sin(b) / k, rho - rho * 2.0 * sa * sa / k) + n * lift;
  }
`;

/** [lon, lat, radius] in radians of a point in globe space (kit/globe/model.ts › toVector). */
export function toPlace([x, y, z]: Vec3): Vec3 {
  const r = Math.hypot(x, y, z) || 1;
  return [Math.atan2(x, z), Math.asin(Math.max(-1, Math.min(1, y / r))), r];
}

export function placeOf([lon, lat]: LonLat, r = 1): Vec3 {
  return [lon * RAD, lat * RAD, r];
}

/** 0→1, slow at both ends. */
export function ease(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c * c * c * (c * (c * 6 - 15) + 10);
}

export function smoothstep(from: number, to: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

export function clampZoom(zoom: number): number {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom));
}
