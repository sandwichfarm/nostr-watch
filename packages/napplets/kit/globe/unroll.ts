// The globe and the flat map are one surface. Its curvature `k` goes from 1 (the
// unit sphere) to 0 (a 2π × π sheet): meridians and parallels are bent less and
// less, at constant length along the equator and the central meridian, so the
// globe opens at the back and unrolls into the equirectangular map (plate
// carrée), the projection a sphere's own longitude/latitude grid lies flat in.
//
// Places are [longitude from the view's centre, latitude, radius], in radians.
// The view's centre stays at the front, so the seam is always opposite the viewer.
// webgl.ts runs the same equations in its vertex shader (UNROLL_GLSL).

import type { LonLat } from '../geo.ts';

export type Vec3 = [number, number, number];

const TAU = Math.PI * 2;
const RAD = Math.PI / 180;
/** Curvature never reaches 0 (it divides); at this the sheet is flat to 0.5%. */
export const MIN_CURVATURE = 1e-3;

export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 6;

/** An angle (radians) brought into [-π, π). */
export function turn(a: number): number {
  return a - TAU * Math.floor((a + Math.PI) / TAU);
}

export interface Placed {
  at: Vec3;
  /** Unit normal: which way the surface faces there. */
  normal: Vec3;
}

/** Where (lon, lat) at radius `r` is when the surface is `flatness` unrolled (0 globe, 1 map). */
export function unroll(lon: number, lat: number, r: number, flatness: number): Placed {
  const k = Math.max(MIN_CURVATURE, 1 - flatness);
  const a = lon * k;
  const b = lat * k;
  const bend = (x: number) => (2 * Math.sin(x / 2) ** 2) / k;
  const rho = 1 - bend(b);
  const normal: Vec3 = [Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)];
  const lift = r - 1;
  return {
    at: [(Math.sin(a) / k) * rho + normal[0] * lift, Math.sin(b) / k + normal[1] * lift, rho - rho * bend(a) + normal[2] * lift],
    normal,
  };
}

export const UNROLL_GLSL = /* glsl */ `
  uniform float flatness;
  uniform float centre;
  float turn(float a) { return a - 6.283185307179586 * floor((a + 3.141592653589793) / 6.283185307179586); }
  vec3 unroll(vec3 place) {
    float k = max(${MIN_CURVATURE}, 1.0 - flatness);
    float a = place.x * k;
    float b = place.y * k;
    float sa = sin(a * 0.5);
    float sb = sin(b * 0.5);
    float rho = 1.0 - 2.0 * sb * sb / k;
    vec3 n = vec3(sin(a) * cos(b), sin(b), cos(a) * cos(b));
    return vec3(sin(a) / k * rho, sin(b) / k, rho - rho * 2.0 * sa * sa / k) + n * (place.z - 1.0);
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

/**
 * Where the view's centre goes when the zoom changes so that the place under
 * `offset` (CSS px from the frame's centre, y down) stays under it. `before`
 * and `after`: radians of the map per CSS pixel at the old and the new zoom.
 * Only the flat map is anchored (`flatness` 1); the globe zooms about its
 * centre, and in between the shift is scaled by how far it is unrolled.
 * Degrees in, degrees out; the latitude is not clamped here.
 */
export function anchoredCentre(centre: { lon: number; lat: number }, offset: { x: number; y: number }, before: number, after: number, flatness: number): { lon: number; lat: number } {
  const shift = ((before - after) * Math.max(0, Math.min(1, flatness))) / RAD;
  const lon = centre.lon + offset.x * shift;
  return { lon: lon - 360 * Math.floor((lon + 180) / 360), lat: centre.lat - offset.y * shift };
}
