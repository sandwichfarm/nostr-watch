// The map's keys, while it has focus (one tab stop: the stage). The markers on
// screen are a roving focus:
//
//   arrows        the nearest marker that way (within 60° of it); with none
//                 focused, the one nearest the centre; with none that way, pan
//   Shift+arrows  pan a quarter of the frame (longitude wraps round)
//   + / =   − / _ zoom in / out (about the focused marker on the flat map)
//   0             reset the view
//   Enter, Space  open the focused marker: a relay opens `relay`, a beacon on the
//                 reports layer is picked; a group zooms in, or lists its members
//                 when they are at one place
//   Escape        close the list, else let go of the marker
//
// No DOM here: main.ts gives `MapKeys` and the unit tests give a fake.

import { UNIT, type Dir } from './zoom.ts';

export interface OnScreen {
  id: string;
  x: number;
  y: number;
}

/** The nearest candidate toward `dir` (screen px, y down), within 60° of it; straight ahead wins over the side. */
export function nearestInDirection<C extends OnScreen>(from: { x: number; y: number }, dir: Dir, candidates: readonly C[], exclude?: string): C | null {
  const [ux, uy] = UNIT[dir];
  let best: C | null = null;
  let score = Infinity;
  for (const c of candidates) {
    if (c.id === exclude) continue;
    const dx = c.x - from.x;
    const dy = c.y - from.y;
    const ahead = dx * ux + dy * uy;
    if (ahead <= 1e-9) continue;
    const side = Math.abs(dx * uy - dy * ux);
    if (side > ahead * Math.tan(Math.PI / 3)) continue;
    const s = Math.hypot(dx, dy) + 2 * side;
    if (s < score) [score, best] = [s, c];
  }
  return best;
}

/** The candidate nearest a point (the first arrow, from the frame's centre). */
export function nearestTo<C extends OnScreen>(at: { x: number; y: number }, candidates: readonly C[]): C | null {
  let best: C | null = null;
  let d = Infinity;
  for (const c of candidates) {
    const e = Math.hypot(c.x - at.x, c.y - at.y);
    if (e < d) [d, best] = [e, c];
  }
  return best;
}

export interface KeyMarker extends OnScreen {
  /** Member ids: one for a single marker. */
  members: string[];
  splittable: boolean;
}

export interface MapKeys {
  /** The markers on screen now. */
  markers(): KeyMarker[];
  /** The frame's size (CSS px). */
  frame(): { width: number; height: number };
  /** The focused marker's id, if any. */
  focused(): string | null;
  focus(id: string | null): void;
  /** Open one marker's member (a relay, a monitor). */
  open(id: string): void;
  /** Zoom toward a group that zooming in splits. */
  zoomInto(marker: KeyMarker): void;
  /** List a group whose members are at one place. */
  list(marker: KeyMarker): void;
  /** Zoom by presses (+1 in, −1 out), about `at` when given. */
  zoom(steps: number, at?: { x: number; y: number }): void;
  reset(): void;
  pan(dir: Dir): void;
  /** Close what is open (the list); true when something was. */
  close(): boolean;
}

const ARROWS: Record<string, Dir> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };

/** What Enter does to a marker. */
export function activate(marker: KeyMarker, map: Pick<MapKeys, 'open' | 'zoomInto' | 'list'>): void {
  if (marker.members.length === 1) map.open(marker.members[0]);
  else if (marker.splittable) map.zoomInto(marker);
  else map.list(marker);
}

/** Handle one key press on the map; true when it was the map's (the caller then prevents the default). */
export function onMapKey(event: { key: string; shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }, map: MapKeys): boolean {
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  const markers = map.markers();
  const id = map.focused();
  const current = id ? markers.find((m) => m.id === id) ?? null : null;
  const dir = ARROWS[event.key];
  if (dir) {
    if (!event.shiftKey) {
      const { width, height } = map.frame();
      const next = current ? nearestInDirection(current, dir, markers, current.id) : nearestTo({ x: width / 2, y: height / 2 }, markers);
      if (next) {
        map.focus(next.id);
        return true;
      }
    }
    map.pan(dir);
    return true;
  }
  switch (event.key) {
    case '+':
    case '=':
      map.zoom(1, current ?? undefined);
      return true;
    case '-':
    case '_':
      map.zoom(-1, current ?? undefined);
      return true;
    case '0':
      map.reset();
      return true;
    case 'Enter':
    case ' ':
      if (!current) return false;
      activate(current, map);
      return true;
    case 'Escape':
      if (map.close()) return true;
      if (id) {
        map.focus(null);
        return true;
      }
      return false;
    default:
      return false;
  }
}
