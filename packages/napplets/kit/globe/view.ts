// How a globe is looked at, the same for both renderers: the point at its centre,
// the zoom, and how far it is unrolled; dragging, wheel zoom, the slow turn, the
// glide to a focused place and the unrolling itself. A renderer calls `step` every
// frame and draws what `lon`, `lat`, `zoom` and `flatness` say.

import { reducedMotion, type GlobeParams, type GlobeView } from './model.ts';
import { anchoredCentre, clampZoom, ease } from './unroll.ts';

const RAD = Math.PI / 180;
/** The globe tilts this far north or south (degrees); the map pans as far as its edge. */
const TILT_MAX = 68.75;
export const UNROLL_MS = 1600;
const GLIDE_MS = 900;

export interface Lens {
  /** Radians of longitude a drag of one CSS pixel turns. */
  perPixel(): number;
  /** Degrees of latitude the centre may be from the equator now. */
  panLimit(): number;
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
      const limit = lens.panLimit();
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
      // on the flat map the place under the pointer stays under it
      const rect = canvas.getBoundingClientRect();
      this.zoomTo(this.zoom * Math.exp(-delta * 0.0008), { x: e.clientX - rect.left, y: e.clientY - rect.top });
    }, { passive: false });
  }

  /**
   * Zoom to `zoom` (clamped), keeping the place under `at` (CSS px in the
   * canvas) where it is on the flat map; without `at`, about the centre.
   */
  zoomTo(zoom: number, at?: { x: number; y: number }): void {
    const before = this.lens.perPixel();
    const was = this.zoom;
    this.zoom = clampZoom(Math.round(zoom * 1000) / 1000);
    if (at && this.zoom !== was && this.flatness > 0) {
      this.glide = null;
      const offset = { x: at.x - this.canvas.clientWidth / 2, y: at.y - this.canvas.clientHeight / 2 };
      const next = anchoredCentre({ lon: this.lon, lat: this.seen() }, offset, before, this.lens.perPixel(), this.flatness);
      const limit = this.lens.panLimit();
      [this.lon, this.lat] = [next.lon, Math.max(-limit, Math.min(limit, next.lat))];
    }
    this.changed();
  }

  /** Move the view by (dx, dy) CSS px: right and down are positive. Longitude wraps round; latitude stops at the edge. */
  panBy(dx: number, dy: number): void {
    this.glide = null;
    const scale = this.lens.perPixel() / RAD;
    const limit = this.lens.panLimit();
    this.lon = wrap(this.lon + dx * scale);
    this.lat = Math.max(-limit, Math.min(limit, this.seen() - dy * scale));
    this.changed();
  }

  /** The latitude at the centre, as far as the projection lets it go. */
  seen(): number {
    const limit = this.lens.panLimit();
    return Math.max(-limit, Math.min(limit, this.lat));
  }

  /** The furthest tilt or pan, between the globe's and the map's (`map`, degrees). */
  limit(map: number): number {
    return TILT_MAX + (map - TILT_MAX) * this.flatness;
  }

  apply(params: Partial<GlobeParams>): void {
    if (params.zoom !== undefined) this.zoom = clampZoom(params.zoom);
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
