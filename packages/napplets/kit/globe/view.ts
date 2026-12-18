// How a globe is looked at, the same for both renderers: the point at its centre,
// the zoom, and how far it is unrolled; dragging, wheel zoom, the slow turn, the
// glide to a focused place and the unrolling itself. A renderer calls `step` every
// frame and draws what `lon`, `lat`, `zoom` and `flatness` say.

import { reducedMotion, type GlobeParams, type GlobeView } from './model.ts';
import { clampZoom, contain, cover, ease, panLimit } from './unroll.ts';

const RAD = Math.PI / 180;
/** The globe tilts this far north or south (degrees); the map pans until a pole is at the frame's edge. */
const TILT_MAX = 68.75;
export const UNROLL_MS = 1600;
const GLIDE_MS = 900;

export interface Lens {
  /** Radians of longitude a drag of one CSS pixel turns. */
  perPixel(): number;
  /** The frame, in CSS pixels. */
  size(): { width: number; height: number };
  /** A click that was not a drag, in client coordinates. */
  tap(x: number, y: number): void;
  /** The pointer is over the canvas with no button down; null when it leaves. Answers whether there is something to click. */
  hover(at: { x: number; y: number } | null): boolean;
}

const wrap = (degrees: number) => degrees - 360 * Math.floor((degrees + 180) / 360);

export class ViewControl {
  lon = 0;
  lat = 22;
  zoom: number;
  /** 0: globe, 1: flat map; in between while it unrolls. */
  flatness: number;
  paused = false;
  /** The zoom is of a box to be shown whole (layers that fit their places), not of the world covering the frame. */
  private boxed = false;
  private target: number;
  private morph: { from: number; at: number } | null = null;
  private glide: { lon: number; lat: number; dLon: number; dLat: number; at: number } | null = null;
  private drag: { x: number; y: number; lon: number; lat: number; moved: boolean } | null = null;
  private listener: ((view: GlobeView) => void) | null = null;
  private readonly still = reducedMotion();

  constructor(private canvas: HTMLCanvasElement, private lens: Lens, params: GlobeParams) {
    this.zoom = clampZoom(params.zoom);
    this.target = this.flatness = params.projection === 'flat' ? 1 : 0;
    this.mark();
    canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;cursor:grab';
    canvas.addEventListener('pointerdown', (e) => {
      this.glide = null;
      this.lat = this.seen();
      lens.hover(null);
      this.drag = { x: e.clientX, y: e.clientY, lon: this.lon, lat: this.lat, moved: false };
      canvas.setPointerCapture(e.pointerId);
      canvas.style.cursor = 'grabbing';
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.drag) {
        canvas.style.cursor = lens.hover({ x: e.clientX, y: e.clientY }) ? 'pointer' : 'grab';
        return;
      }
      const [dx, dy] = [e.clientX - this.drag.x, e.clientY - this.drag.y];
      if (Math.abs(dx) + Math.abs(dy) > 3) this.drag.moved = true;
      if (!this.drag.moved) return;
      const scale = lens.perPixel() / RAD;
      this.lon = wrap(this.drag.lon - dx * scale);
      const limit = this.limit();
      this.lat = Math.max(-limit, Math.min(limit, this.drag.lat + dy * scale));
    });
    const release = (e: PointerEvent, tap: boolean) => {
      const { drag } = this;
      if (!drag) return;
      this.drag = null;
      canvas.style.cursor = 'grab';
      if (drag.moved) this.changed();
      else if (tap) lens.tap(e.clientX, e.clientY);
    };
    canvas.addEventListener('pointerup', (e) => release(e, true));
    canvas.addEventListener('pointercancel', (e) => release(e, false));
    canvas.addEventListener('pointerleave', () => lens.hover(null));
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      // by distance, so a trackpad's many small steps zoom as far as a wheel's few large ones
      const delta = Math.max(-150, Math.min(150, e.deltaY * (e.deltaMode === 1 ? 33 : 1)));
      const from = this.target ? this.mapZoom() : this.zoom;
      const to = Math.max(this.target ? 1 : 0, clampZoom(Math.round(from * Math.exp(-delta * 0.0008) * 1000) / 1000));
      // the map is as far out as it goes: the globe's own zoom stays
      if (to === from) return;
      this.zoom = to;
      this.boxed = false;
      this.changed();
    }, { passive: false });
  }

  /** The latitude at the centre, as far as the projection lets it go. */
  seen(): number {
    const limit = this.limit();
    return Math.max(-limit, Math.min(limit, this.lat));
  }

  /** The flat map's zoom: never less than covers the frame. */
  mapZoom(): number {
    const { width, height } = this.lens.size();
    return Math.max(1, this.zoom * (this.boxed ? contain(width, height) : 1));
  }

  /** Pixels per radian on the flat map. */
  mapScale(): number {
    const { width, height } = this.lens.size();
    return cover(width, height) * this.mapZoom();
  }

  /** The furthest tilt or pan (degrees), between the globe's and the map's. */
  private limit(): number {
    const { width, height } = this.lens.size();
    return TILT_MAX + (panLimit(width, height, this.mapZoom()) - TILT_MAX) * this.flatness;
  }

  /** Look at a place. `whole`: `zoom` is of a 2:1 box around it, 360 over its width in degrees, and the flat map shows all of it. */
  look({ lon = this.lon, lat = this.lat, zoom, whole = false }: Partial<GlobeView> & { whole?: boolean }): void {
    if (zoom !== undefined) {
      this.apply({ zoom });
      this.boxed = whole;
    }
    this.focus(lon, lat, false);
  }

  apply(params: Partial<GlobeParams>): void {
    if (params.zoom !== undefined) {
      this.zoom = clampZoom(params.zoom);
      this.boxed = false;
    }
    if (params.projection !== undefined) {
      const target = params.projection === 'flat' ? 1 : 0;
      if (target === this.target) return;
      this.target = target;
      if (this.still) this.flatness = target;
      else this.morph = { from: this.flatness, at: performance.now() };
      this.mark();
    }
  }

  /** Advance to `now`; `rotation` in degrees per second. */
  step(now: number, dt: number, rotation: number): void {
    if (this.morph) {
      const t = (now - this.morph.at) / UNROLL_MS;
      this.flatness = this.morph.from + (this.target - this.morph.from) * ease(t);
      if (t >= 1) {
        this.flatness = this.target;
        this.morph = null;
      }
      this.mark();
    }
    if (this.glide) {
      const t = (now - this.glide.at) / GLIDE_MS;
      const e = ease(t);
      this.lon = wrap(this.glide.lon + this.glide.dLon * e);
      this.lat = this.glide.lat + this.glide.dLat * e;
      if (t >= 1) this.glide = null;
    } else if (!this.paused && !this.drag && !this.still) this.lon = wrap(this.lon - rotation * dt);
  }

  focus(lon: number, lat: number, smooth: boolean): void {
    const to = Math.max(-TILT_MAX, Math.min(TILT_MAX, lat));
    if (smooth && !this.still) this.glide = { lon: this.lon, lat: this.lat, dLon: wrap(lon - this.lon), dLat: to - this.lat, at: performance.now() };
    else [this.glide, this.lon, this.lat] = [null, wrap(lon), to];
  }

  view(): GlobeView {
    const round = (x: number) => Math.round(x * 100) / 100;
    // gliding: where it is going, so what is remembered is the place and not the way there
    const { glide } = this;
    return { lon: round(glide ? wrap(glide.lon + glide.dLon) : this.lon), lat: round(glide ? glide.lat + glide.dLat : this.lat), zoom: this.zoom };
  }

  onChange(listener: (view: GlobeView) => void): void {
    this.listener = listener;
  }

  private changed(): void {
    this.listener?.(this.view());
  }

  /** The state on the canvas, for a stylesheet or a test. */
  private mark(): void {
    const { dataset } = this.canvas;
    dataset.projection = this.target ? 'flat' : 'globe';
    dataset.flatness = String(Math.round(this.flatness * 1000) / 1000);
  }
}
