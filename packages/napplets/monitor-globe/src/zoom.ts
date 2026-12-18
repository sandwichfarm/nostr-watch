// Zoom and pan by button and key: steps, the view a reset goes back to, and how
// far an arrow pans. The wheel's anchor (the place under the pointer stays put
// on the flat map) is kit/globe/unroll.ts › anchoredCentre, used by the view.

import type { GlobeView } from '../../kit/globe/model.ts';
import { clampZoom } from '../../kit/globe/unroll.ts';
import type { Settings } from './params.ts';

/** One press of + or −. */
export const ZOOM_STEP = 1.5;
/** One Shift+arrow (or an arrow with no marker that way) pans this share of the frame. */
export const PAN_SHARE = 0.25;

/** The zoom after `steps` presses (+1 in, −1 out), clamped. */
export function zoomStep(zoom: number, steps: number): number {
  return clampZoom(Math.round(zoom * ZOOM_STEP ** steps * 1000) / 1000);
}

/**
 * Where reset (0, or the ⟲ button) goes: the view a layer fitted to its places,
 * else the whole world at zoom 1, the map centred on the equator and the globe
 * at its usual tilt, keeping the longitude.
 */
export function resetView(projection: Settings['projection'], fit: GlobeView | null, lon: number): GlobeView {
  if (fit) return fit;
  return projection === 'flat' ? { lon: 0, lat: 0, zoom: 1 } : { lon, lat: 22, zoom: 1 };
}

export type Dir = 'left' | 'right' | 'up' | 'down';
export const UNIT: Record<Dir, [number, number]> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };

/** CSS px to pan the view by for one press toward `dir` in a frame `width` × `height`. */
export function panStep(dir: Dir, width: number, height: number): [number, number] {
  const [x, y] = UNIT[dir];
  return [x * width * PAN_SHARE, y * height * PAN_SHARE];
}
