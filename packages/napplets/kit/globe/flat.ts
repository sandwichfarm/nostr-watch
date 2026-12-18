// The same globe on a 2D canvas (orthographic projection), for a shell or
// browser without WebGL. Same API, same look, less depth. It unrolls into the
// flat map by the same equations (kit/globe/unroll.ts).

import { WORLD_LINES, type LonLat } from '../geo.ts';
import { colours, onColours } from '../theme.ts';
import { age, arcPoints, DEFAULT_GLOBE, nearest, pulseAt, reducedMotion, surfacePath, type Beacon, type Globe, type GlobeParams, type GlobePoint, type Projectile, type Ring } from './model.ts';
import { placeOf, smoothstep, toPlace, turn, unroll, type Vec3 } from './unroll.ts';
import { ViewControl } from './view.ts';

export function createFlatGlobe(container: HTMLElement, initial: Partial<GlobeParams> = {}): Globe {
  let params: GlobeParams = { ...DEFAULT_GLOBE, ...initial };
  const canvas = document.createElement('canvas');
  canvas.dataset.testid = 'globe';
  canvas.dataset.renderer = '2d';
  container.append(canvas);
  const ctx = canvas.getContext('2d')!;
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  let W = 0;
  let H = 0;
  let fading: GlobePoint[] = [];
  let fixed: GlobePoint[] = [];
  let beacons: Beacon[] = [];
  const flights: (Projectile & { arc?: Vec3[] })[] = [];
  let network: Vec3[][] = [];
  let landed: Ring[] = [];
  let pickHandler: ((id: string | null, x: number, y: number) => void) | null = null;
  let hoverHandler: ((id: string | null, x: number, y: number) => void) | null = null;
  let palette = colours();
  const stopTheme = onColours((next) => (palette = next));
  const css = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

  const resize = () => {
    W = container.clientWidth;
    H = container.clientHeight;
    canvas.width = Math.max(1, W * dpr);
    canvas.height = Math.max(1, H * dpr);
  };
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();

  const globeRadius = () => Math.min(W, H) * 0.42 * view.zoom;
  /** Pixels per radian on the flat map; at zoom 1 the whole world fits. */
  const mapRadius = () => (Math.min(W / (2 * Math.PI), H / Math.PI) / 1.06) * view.zoom;
  const radius = () => globeRadius() * (1 - view.flatness) + mapRadius() * view.flatness;
  const view: ViewControl = new ViewControl(
    canvas,
    {
      perPixel: () => 1 / Math.max(1, radius()),
      panLimit: () => view.limit((Math.max(0, (Math.PI / 2) * 1.06 - H / 2 / Math.max(1, mapRadius())) * 180) / Math.PI),
      tap: (x, y) => pickHandler?.(pickAt(x, y), x, y),
      hover(at) {
        const id = at && hoverHandler ? pickAt(at.x, at.y) : null;
        hoverHandler?.(id, at?.x ?? 0, at?.y ?? 0);
        return id !== null;
      },
    },
    params,
  );

  /** [x, y, z] of a point already unrolled; `facing` (z) > 0 faces the viewer. */
  function screen(lon: number, lat: number, r: number): Vec3 {
    const { at, normal } = unroll(lon, lat, r, view.flatness);
    const f = view.flatness;
    const seen = (view.seen() * Math.PI) / 180;
    const t = seen * (1 - f);
    const [cos, sin] = [Math.cos(t), Math.sin(t)];
    const scale = radius();
    return [W / 2 + at[0] * scale, H / 2 - (at[1] * cos - at[2] * sin - seen * f) * scale, normal[1] * sin + normal[2] * cos];
  }
  const fromCentre = (lon: number) => turn(lon - (view.lon * Math.PI) / 180);
  const project = ([lon, lat, r]: Vec3): Vec3 => screen(fromCentre(lon), lat, r);
  const ll = (at: LonLat): Vec3 => project(placeOf(at));

  /** A line of [lon, lat, radius], left out where it is behind the globe or crosses the map's seam. */
  function polyline(points: readonly Vec3[]): void {
    let pen = false;
    let before = 0;
    ctx.beginPath();
    for (const [lon, lat, r] of points) {
      const l = fromCentre(lon);
      const [x, y, z] = screen(l, lat, r);
      if (Math.abs(l - before) > Math.PI) pen = false;
      before = l;
      if (z > -0.02) {
        if (pen) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
        pen = true;
      } else pen = false;
    }
    ctx.stroke();
  }
  const graticule: Vec3[][] = [];
  for (let lon = -180; lon < 180; lon += 15) graticule.push(Array.from({ length: 37 }, (_, i) => placeOf([lon, -90 + i * 5])));
  for (let lat = -90; lat <= 90; lat += 15) graticule.push(Array.from({ length: 73 }, (_, i) => placeOf([-180 + i * 5, lat])));
  const borders = WORLD_LINES.map((line) => line.map((at) => placeOf(at)));

  /** The surface's outline: the globe's limb, or the sheet's edge as far round as it faces the viewer. */
  function outline(): void {
    const f = view.flatness;
    ctx.beginPath();
    if (f === 0) {
      ctx.arc(W / 2, H / 2, radius(), 0, Math.PI * 2);
      return;
    }
    const side = Math.min(Math.PI, Math.PI / 2 / Math.max(1e-3, 1 - f));
    const steps = 24;
    const edge: Vec3[] = [];
    for (let i = 0; i <= steps; i++) edge.push(screen(side, -Math.PI / 2 + (Math.PI * i) / steps, 1));
    for (let i = 0; i <= steps; i++) edge.push(screen(side - (2 * side * i) / steps, Math.PI / 2, 1));
    for (let i = 0; i <= steps; i++) edge.push(screen(-side, Math.PI / 2 - (Math.PI * i) / steps, 1));
    for (let i = 0; i <= steps; i++) edge.push(screen(-side + (2 * side * i) / steps, -Math.PI / 2, 1));
    edge.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function pickAt(clientX: number, clientY: number): string | null {
    const rect = canvas.getBoundingClientRect();
    return nearest(clientX - rect.left, clientY - rect.top, beacons, [...fixed, ...fading], (at) => {
      const [x, y, z] = ll(at);
      return { x, y, front: z > 0 };
    });
  }

  let last = performance.now();
  let frame = 0;
  const still = reducedMotion();
  function tick(now: number): void {
    frame = requestAnimationFrame(tick);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    view.step(now, dt, params.rotation);
    // theme colours may be 3-digit hex; the alpha suffixes below need 6 digits
    const pri = palette.primary.length === 4 ? `#${[...palette.primary.slice(1)].map((ch) => ch + ch).join('')}` : palette.primary;
    const acc = css('--accent', '#3ee8ff');
    const warn = css('--warn', '#ffb000');
    const pick = (c: string) => (c === 'primary' ? pri : c === 'accent' ? acc : c === 'warn' ? warn : c);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const R = radius();
    const globe = 1 - smoothstep(0, 0.04, view.flatness);
    if (globe > 0) {
      const g = ctx.createRadialGradient(W / 2, H / 2, R * 0.8, W / 2, H / 2, R * 1.25);
      g.addColorStop(0, 'transparent');
      ctx.globalAlpha = params.glow * globe;
      g.addColorStop(0.6, `${pri}33`);
      g.addColorStop(1, 'transparent');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(W / 2, H / 2, R * 1.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    // the same halo around the map, as a shadow of the sheet
    const sheet = params.glow * smoothstep(0.8, 1, view.flatness);
    outline();
    ctx.fillStyle = palette.background;
    ctx.shadowColor = sheet > 0 ? `${pri}${Math.round(sheet * 0x88).toString(16).padStart(2, '0')}` : 'transparent';
    ctx.shadowBlur = sheet > 0 ? R * 0.4 * dpr : 0;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.strokeStyle = `${pri}66`;
    ctx.lineWidth = 1;
    ctx.stroke();
    if (params.mesh) {
      ctx.strokeStyle = `${pri}26`;
      ctx.lineWidth = 0.6;
      for (const line of graticule) polyline(line);
    }
    if (params.borders) {
      ctx.strokeStyle = `${pri}b0`;
      ctx.lineWidth = 0.7;
      for (const line of borders) polyline(line);
    }
    if (params.animation === 'fibre') {
      ctx.strokeStyle = acc;
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 0.9;
      for (const line of network) polyline(line);
      ctx.globalAlpha = 1;
    }
    const life = params.cooldown * 1000;
    fading = fading.filter((p) => age(p.born, now, life) < 1);
    for (const p of fixed) {
      const [x, y, z] = ll(p.at);
      if (z <= 0) continue;
      ctx.fillStyle = pick(p.color);
      ctx.globalAlpha = p.alpha ?? 0.9;
      ctx.beginPath();
      ctx.arc(x, y, (p.size ?? params.pointSize) * 0.8, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const p of fading) {
      const [x, y, z] = ll(p.at);
      if (z <= 0) continue;
      const a = 1 - age(p.born, now, life);
      ctx.fillStyle = pick(p.color);
      ctx.globalAlpha = 0.15 + 0.85 * a;
      ctx.beginPath();
      ctx.arc(x, y, (p.size ?? params.pointSize) * (0.6 + a * 0.7), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (const b of beacons) {
      const [x, y, z] = ll(b.at);
      if (z <= 0) continue;
      ctx.fillStyle = ctx.strokeStyle = b.color ?? (b.selected ? warn : acc);
      ctx.beginPath();
      ctx.arc(x, y, b.selected ? 5 : 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, b.selected ? 11 : 7, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (let i = flights.length - 1; i >= 0; i--) {
      const f = flights[i];
      const t = Math.min(1, (now - f.fired) / f.duration);
      let fade: number;
      ctx.strokeStyle = ctx.fillStyle = pick(f.color);
      if (f.path) {
        // a pulse out along the fibre and back, paced by distance; it lands half way
        const pulse = pulseAt(f.path, t);
        fade = t < 1 ? 1 : Math.max(0, 1 - (now - f.fired - f.duration) / 1500);
        ctx.globalAlpha = 0.9 * fade;
        ctx.lineWidth = 1.4;
        polyline(f.path.points.slice(0, Math.max(2, pulse.lit)).map(toPlace));
        const [hx, hy, hz] = project(toPlace(pulse.head));
        if (t < 1 && hz > 0) {
          ctx.globalAlpha = 1;
          ctx.beginPath();
          ctx.arc(hx, hy, params.pointSize * 1.1, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        const path = (f.arc ??= arcPoints(f.from, f.to, 96).map(toPlace));
        const shown = path.slice(0, Math.max(2, Math.ceil(t * path.length)));
        fade = t < 1 ? 1 : Math.max(0, 1 - (now - f.fired - f.duration) / 2500);
        ctx.globalAlpha = 0.85 * fade;
        ctx.lineWidth = 1.2;
        polyline(shown);
      }
      ctx.globalAlpha = 1;
      if ((f.path ? t >= 0.5 : t >= 1) && !f.landed) {
        f.landed = true;
        landed.push({ at: f.to, color: f.color, born: now });
        fading.push({ id: f.id ?? '', at: f.to, color: f.color, born: now });
        f.onLand?.();
      }
      if (fade <= 0) flights.splice(i, 1);
    }
    landed = landed.filter((r) => now - r.born < 1400);
    for (const r of landed) {
      const [x, y, z] = ll(r.at);
      if (z <= 0) continue;
      const t = (now - r.born) / 1400;
      ctx.strokeStyle = pick(r.color);
      ctx.globalAlpha = 1 - t;
      ctx.beginPath();
      ctx.arc(x, y, 4 + t * 14, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  frame = requestAnimationFrame(tick);

  return {
    kind: '2d',
    setParams(next) {
      params = { ...params, ...next };
      view.apply(next);
    },
    flash(point) {
      fading.push({ ...point, born: point.born ?? performance.now() });
      if (fading.length > 3000) fading.splice(0, fading.length - 3000);
    },
    setPoints(points) {
      fixed = points;
    },
    setBeacons(next) {
      beacons = next;
    },
    fire(from, to, color, onLand, options = {}) {
      const path = options.path ? surfacePath(options.path, 0.01, 1) : undefined;
      flights.push({ from, to, color, fired: performance.now(), duration: still ? 1 : Math.max(1, options.duration ?? params.flight * 1000), onLand, path, id: options.id });
    },
    setNetwork(lines) {
      network = lines.map((line) => surfacePath(line, 0.02, 1).points.map(toPlace));
    },
    onPick(handler) {
      pickHandler = handler;
    },
    onHover(handler) {
      hoverHandler = handler;
    },
    focus([lon, lat], smooth = false) {
      view.focus(lon, lat, smooth);
    },
    view: () => view.view(),
    screenOf(at) {
      const [x, y, z] = ll(at);
      return { x, y, front: z > 0 };
    },
    zoomTo(zoom, at) {
      view.zoomTo(zoom, at);
    },
    panBy(dx, dy) {
      view.panBy(dx, dy);
    },
    setView(next) {
      if (next.zoom !== undefined) view.apply({ zoom: next.zoom });
      view.focus(next.lon ?? view.lon, next.lat ?? view.lat, false);
    },
    onView(handler) {
      view.onChange(handler);
    },
    setPaused(next) {
      view.paused = next;
    },
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      stopTheme();
      canvas.remove();
    },
  };
}
