// The same globe on a 2D canvas (orthographic projection), for a shell or
// browser without WebGL. Same API, same look, less depth.

import { WORLD_LINES, type LonLat } from '../geo.ts';
import { colours, onColours } from '../theme.ts';
import { age, arcPoints, DEFAULT_GLOBE, pulseAt, reducedMotion, surfacePath, toVector, type Beacon, type Globe, type GlobeParams, type GlobePoint, type Projectile, type Ring } from './model.ts';

export function createFlatGlobe(container: HTMLElement, initial: Partial<GlobeParams> = {}): Globe {
  let params: GlobeParams = { ...DEFAULT_GLOBE, ...initial };
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;cursor:grab';
  canvas.dataset.testid = 'globe';
  canvas.dataset.renderer = '2d';
  container.append(canvas);
  const ctx = canvas.getContext('2d')!;
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  let W = 0;
  let H = 0;
  let zoom = 1;
  let rot = 0; // degrees of longitude
  let tilt = 22; // degrees: positive shows the north
  let paused = false;
  let held = false;
  let fading: GlobePoint[] = [];
  let fixed: GlobePoint[] = [];
  let beacons: Beacon[] = [];
  const flights: (Projectile & { arc?: [number, number, number][] })[] = [];
  let network: [number, number, number][][] = [];
  let landed: Ring[] = [];
  let pickHandler: ((id: string | null) => void) | null = null;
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

  const radius = () => Math.min(W, H) * 0.42 * zoom;
  /** [x, y, z]: z > 0 faces the viewer. */
  function project(v: [number, number, number], lift = 1): [number, number, number] {
    const r = radius() * lift;
    const a = (rot * Math.PI) / 180;
    const t = (tilt * Math.PI) / 180;
    const x1 = v[0] * Math.cos(a) + v[2] * Math.sin(a);
    const z1 = -v[0] * Math.sin(a) + v[2] * Math.cos(a);
    const y2 = v[1] * Math.cos(t) - z1 * Math.sin(t);
    const z2 = v[1] * Math.sin(t) + z1 * Math.cos(t);
    return [W / 2 + x1 * r, H / 2 - y2 * r, z2];
  }
  const ll = (at: LonLat, lift = 1) => project(toVector(at), lift);

  function polyline(points: [number, number, number][]): void {
    let pen = false;
    ctx.beginPath();
    for (const [x, y, z] of points) {
      if (z > -0.02) {
        if (pen) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
        pen = true;
      } else pen = false;
    }
    ctx.stroke();
  }
  const graticule: LonLat[][] = [];
  for (let lon = -180; lon < 180; lon += 15) graticule.push(Array.from({ length: 37 }, (_, i) => [lon, -90 + i * 5] as LonLat));
  for (let lat = -75; lat <= 75; lat += 15) graticule.push(Array.from({ length: 73 }, (_, i) => [-180 + i * 5, lat] as LonLat));

  let drag: { x: number; y: number; rot: number; tilt: number; moved: boolean } | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, rot, tilt, moved: false };
    canvas.setPointerCapture(e.pointerId);
    held = true;
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 3) drag.moved = true;
    rot = drag.rot - (e.clientX - drag.x) * 0.35;
    tilt = Math.max(-70, Math.min(70, drag.tilt + (e.clientY - drag.y) * 0.35));
  });
  canvas.addEventListener('pointerup', (e) => {
    const moved = drag?.moved;
    drag = null;
    held = false;
    if (moved) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    let best: { id: string; d: number } | null = null;
    for (const b of beacons) {
      const [bx, by, bz] = ll(b.at);
      const d = Math.hypot(bx - x, by - y);
      if (bz > 0 && d < 14 && (!best || d < best.d)) best = { id: b.id, d };
    }
    pickHandler?.(best?.id ?? null);
  });
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      zoom = Math.max(0.6, Math.min(2.5, zoom * (1 - Math.sign(e.deltaY) * 0.08)));
    },
    { passive: false },
  );

  let last = performance.now();
  let frame = 0;
  const still = reducedMotion();
  function tick(now: number): void {
    frame = requestAnimationFrame(tick);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!paused && !held && !still) rot -= params.rotation * dt;
    // theme colours may be 3-digit hex; the alpha suffixes below need 6 digits
    const pri = palette.primary.length === 4 ? `#${[...palette.primary.slice(1)].map((ch) => ch + ch).join('')}` : palette.primary;
    const acc = css('--accent', '#3ee8ff');
    const warn = css('--warn', '#ffb000');
    const pick = (c: string) => (c === 'primary' ? pri : c === 'accent' ? acc : c === 'warn' ? warn : c);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const R = radius();
    const g = ctx.createRadialGradient(W / 2, H / 2, R * 0.8, W / 2, H / 2, R * 1.25);
    g.addColorStop(0, 'transparent');
    ctx.globalAlpha = params.glow;
    g.addColorStop(0.6, `${pri}33`);
    g.addColorStop(1, 'transparent');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, R * 1.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = palette.background;
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, R, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = `${pri}66`;
    ctx.lineWidth = 1;
    ctx.stroke();
    if (params.mesh) {
      ctx.strokeStyle = `${pri}26`;
      ctx.lineWidth = 0.6;
      for (const line of graticule) polyline(line.map((p) => ll(p)));
    }
    if (params.borders) {
      ctx.strokeStyle = `${pri}b0`;
      ctx.lineWidth = 0.7;
      for (const line of WORLD_LINES) polyline(line.map((p) => ll(p)));
    }
    if (params.animation === 'fibre') {
      ctx.strokeStyle = acc;
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 0.9;
      for (const line of network) polyline(line.map((v) => project(v, 1)));
      ctx.globalAlpha = 1;
    }
    const life = params.cooldown * 1000;
    fading = fading.filter((p) => age(p.born, now, life) < 1);
    for (const p of fixed) {
      const [x, y, z] = ll(p.at);
      if (z <= 0) continue;
      ctx.fillStyle = pick(p.color);
      ctx.globalAlpha = 0.9;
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
      ctx.fillStyle = ctx.strokeStyle = b.selected ? warn : acc;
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
        polyline(f.path.points.slice(0, Math.max(2, pulse.lit)).map((v) => project(v, 1)));
        const [hx, hy, hz] = project(pulse.head, 1);
        if (t < 1 && hz > 0) {
          ctx.globalAlpha = 1;
          ctx.beginPath();
          ctx.arc(hx, hy, params.pointSize * 1.1, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        const path = (f.arc ??= arcPoints(f.from, f.to));
        const shown = path.slice(0, Math.max(2, Math.ceil(t * path.length)));
        fade = t < 1 ? 1 : Math.max(0, 1 - (now - f.fired - f.duration) / 2500);
        ctx.globalAlpha = 0.85 * fade;
        ctx.lineWidth = 1.2;
        polyline(shown.map((v) => project(v as [number, number, number], 1)));
      }
      ctx.globalAlpha = 1;
      if ((f.path ? t >= 0.5 : t >= 1) && !f.landed) {
        f.landed = true;
        landed.push({ at: f.to, color: f.color, born: now });
        fading.push({ id: `land-${now}`, at: f.to, color: f.color, born: now });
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
      flights.push({ from, to, color, fired: performance.now(), duration: still ? 1 : Math.max(1, options.duration ?? params.flight * 1000), onLand, path });
    },
    setNetwork(lines) {
      network = lines.map((line) => surfacePath(line, 0.02, 1).points);
    },
    onPick(handler) {
      pickHandler = handler;
    },
    focus([lon, lat]) {
      rot = -lon;
      tilt = Math.max(-70, Math.min(70, lat));
    },
    setPaused(next) {
      paused = next;
    },
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      stopTheme();
      canvas.remove();
    },
  };
}
