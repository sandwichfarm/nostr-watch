// The loader: one canvas filling the body, edge to edge, until the first
// data paints. One of three scenes is picked at random per load, each about
// relays being watched:
//   radar  rings and a sweeping beam; relays blip where it passes and fade
//   field  a dot grid; pings ripple out from a few monitors, and each dot
//          flashes green, amber or red as the wave reaches it
//   mesh   relays linked to their neighbours; published events gossip out
//          over the mesh hop by hop, each relay ringing as the wave reaches it
// Colours come from the theme (--primary, --accent, --warn, --bad) and follow
// it. requestAnimationFrame only; under reduced motion one still frame.
// It is a backdrop: anything the napplet mounts before its data (a globe, a
// panel) draws over it. The status line stays on top and stays the source of truth.

import { onColours } from './theme.ts';

export type LoaderKind = 'radar' | 'field' | 'mesh';
export const LOADER_KINDS: readonly LoaderKind[] = ['radar', 'field', 'mesh'];

export interface LoaderOptions {
  /** Tests only: draw this scene instead of a random one. */
  kind?: LoaderKind;
  /** Tests only: a fixed layout. */
  seed?: number;
}

let forced: LoaderOptions = {};

/** Tests only (harness/loader.html): the scene and seed every later `startLoader` uses. */
export function forceLoader(options: LoaderOptions): void {
  forced = { ...options };
}

type RGB = [number, number, number];
interface Palette { primary: RGB; accent: RGB; warn: RGB; bad: RGB }

/** Seconds into the animation the still frame (and the first frame) shows: the scene is already busy. */
const WARM = 2.4;
const TAU = Math.PI * 2;

function rng(seed: number): () => number {
  let state = Math.abs(Math.floor(seed)) % 2147483646 + 1;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

const clamp = (value: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, value));
const rgba = ([r, g, b]: RGB, alpha: number) => `rgba(${r},${g},${b},${clamp(alpha, 0, 1).toFixed(3)})`;

/** The theme's colours as rgb: --accent is a color-mix(), so let the browser resolve each one. */
function palette(container: HTMLElement): Palette {
  const probe = document.createElement('span');
  probe.style.display = 'none';
  container.append(probe);
  const pixel = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const read = (token: string, fallback: RGB): RGB => {
    probe.style.color = `var(${token})`;
    const css = getComputedStyle(probe).color;
    if (!pixel || !css) return fallback;
    pixel.clearRect(0, 0, 1, 1);
    pixel.fillStyle = `rgb(${fallback.join(',')})`;
    pixel.fillStyle = css;
    pixel.fillRect(0, 0, 1, 1);
    const [r, g, b] = pixel.getImageData(0, 0, 1, 1).data;
    return [r, g, b];
  };
  const colours: Palette = {
    primary: read('--primary', [57, 255, 136]),
    accent: read('--accent', [62, 232, 255]),
    warn: read('--warn', [255, 176, 0]),
    bad: read('--bad', [255, 77, 109]),
  };
  probe.remove();
  return colours;
}

interface Scene {
  draw(ctx: CanvasRenderingContext2D, w: number, h: number, s: number, colours: Palette): void;
}

function radar(seed: number, w: number, h: number): Scene {
  const random = rng(seed);
  const count = Math.round(clamp((w * h) / 450, 70, 700));
  const dots = Array.from({ length: count }, () => ({ a: random() * TAU, r: Math.sqrt(random()), q: random() }));
  const speed = 1.4;
  return {
    draw(ctx, w, h, s, c) {
      const cx = w / 2, cy = h / 2, m = Math.hypot(w, h) / 2;
      ctx.lineWidth = 0.75;
      ctx.strokeStyle = rgba(c.primary, 0.2);
      ctx.beginPath();
      for (let r = m / 6; r < m; r += m / 6) {
        ctx.moveTo(cx + r, cy);
        ctx.arc(cx, cy, r, 0, TAU);
      }
      ctx.moveTo(0, cy); ctx.lineTo(w, cy); ctx.moveTo(cx, 0); ctx.lineTo(cx, h);
      ctx.stroke();
      const angle = (s * speed) % TAU;
      // the beam: a wedge trailing the sweep, brightest at its leading edge
      const beam = ctx.createConicGradient(angle - 0.9, cx, cy);
      beam.addColorStop(0, rgba(c.primary, 0));
      beam.addColorStop(0.143, rgba(c.primary, 0.34));
      beam.addColorStop(0.1431, rgba(c.primary, 0));
      ctx.fillStyle = beam;
      ctx.fillRect(0, 0, w, h);
      const size = clamp(Math.min(w, h) / 160, 1.2, 2.2);
      for (const dot of dots) {
        // seconds since the beam last passed this dot: no state, so any frame can be drawn on its own
        const age = (((angle - dot.a) % TAU) + TAU) % TAU / speed;
        if (age > 3) continue;
        ctx.fillStyle = rgba(dot.q > 0.97 ? c.bad : dot.q > 0.85 ? c.warn : c.primary, 1 - age / 3);
        ctx.beginPath();
        ctx.arc(cx + Math.cos(dot.a) * dot.r * m, cy + Math.sin(dot.a) * dot.r * m, size, 0, TAU);
        ctx.fill();
      }
    },
  };
}

function field(seed: number): Scene {
  const random = rng(seed);
  const sources = Array.from({ length: 3 }, () => [0.1 + random() * 0.8, 0.1 + random() * 0.8] as const);
  const salt = Math.floor(random() * 1000);
  return {
    draw(ctx, w, h, s, c) {
      const m = Math.hypot(w, h) / 2;
      const step = clamp(Math.min(w, h) / 22, 8, 14);
      const dot = Math.max(2, step * 0.22);
      const speed = m * 0.9;
      const band = Math.max(24, m * 0.09);
      const span = m * 1.6;
      for (let iy = 0, y = step / 2; y < h; iy++, y += step) {
        for (let ix = 0, x = step / 2; x < w; ix++, x += step) {
          let wave = 0;
          for (let i = 0; i < sources.length; i++) {
            const d = Math.hypot(x - sources[i][0] * w, y - sources[i][1] * h);
            const phase = ((s * speed + i * span * 0.37) % span) - d;
            const v = phase > 0 && phase < band ? 1 - phase / band : 0;
            if (v > wave) wave = v;
          }
          // which relays answer slowly or not at all: fixed per dot
          const which = ((ix * 7919 + iy * 104729 + salt) >>> 0) % 20;
          const colour = wave > 0.05 ? (which === 0 ? c.bad : which < 3 ? c.warn : c.primary) : c.primary;
          ctx.fillStyle = rgba(colour, 0.13 + wave * 0.87);
          ctx.fillRect(x - dot / 2, y - dot / 2, dot, dot);
        }
      }
    },
  };
}

// mesh: relays on a Delaunay mesh, linked only to their neighbours. Every few
// seconds a relay publishes and the event floods out hop by hop: each link
// lights as the wave crosses it, each relay rings as it is reached, green, amber
// when late, red never (and a dead relay passes nothing on). Kept low contrast:
// it is a backdrop.

interface Point { x: number; y: number }
type Health = 'ok' | 'warn' | 'bad';

/** Evenly spread points (best-candidate sampling), in pixels, running a little past the edges. */
function spread(random: () => number, n: number, w: number, h: number, pad = -0.05): Point[] {
  const pts: Point[] = [];
  for (let i = 0; i < n; i++) {
    let best: Point = { x: 0, y: 0 }, far = -1;
    for (let c = 0; c < 12; c++) {
      const x = (pad + random() * (1 - 2 * pad)) * w, y = (pad + random() * (1 - 2 * pad)) * h;
      let d = Infinity;
      for (const p of pts) d = Math.min(d, (p.x - x) ** 2 + (p.y - y) ** 2);
      if (d > far) { far = d; best = { x, y }; }
    }
    pts.push(best);
  }
  return pts;
}

/** Bowyer–Watson: the Delaunay edges of the points, the long slivers along the hull dropped. */
function delaunay(pts: Point[]): [number, number][] {
  const big = 1e5;
  const all = [...pts, { x: -big, y: -big }, { x: big * 2, y: -big }, { x: 0, y: big * 2 }];
  const n = pts.length;
  type Tri = [number, number, number];
  const circle = ([a, b, c]: Tri) => {
    const A = all[a], B = all[b], C = all[c];
    const d = 2 * (A.x * (B.y - C.y) + B.x * (C.y - A.y) + C.x * (A.y - B.y));
    const x = ((A.x ** 2 + A.y ** 2) * (B.y - C.y) + (B.x ** 2 + B.y ** 2) * (C.y - A.y) + (C.x ** 2 + C.y ** 2) * (A.y - B.y)) / d;
    const y = ((A.x ** 2 + A.y ** 2) * (C.x - B.x) + (B.x ** 2 + B.y ** 2) * (A.x - C.x) + (C.x ** 2 + C.y ** 2) * (B.x - A.x)) / d;
    return { x, y, r: (A.x - x) ** 2 + (A.y - y) ** 2 };
  };
  const key = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
  let tris: { t: Tri; c: ReturnType<typeof circle> }[] = [{ t: [n, n + 1, n + 2], c: circle([n, n + 1, n + 2]) }];
  for (let i = 0; i < n; i++) {
    const p = all[i];
    const open = new Map<string, number>();
    const keep: typeof tris = [];
    for (const tri of tris) {
      if ((p.x - tri.c.x) ** 2 + (p.y - tri.c.y) ** 2 >= tri.c.r) { keep.push(tri); continue; }
      const [a, b, c] = tri.t;
      for (const k of [key(a, b), key(b, c), key(c, a)]) open.set(k, (open.get(k) ?? 0) + 1);
    }
    for (const [k, count] of open) {
      if (count !== 1) continue;
      const [a, b] = k.split(',').map(Number);
      const t: Tri = [a, b, i];
      keep.push({ t, c: circle(t) });
    }
    tris = keep;
  }
  const edges = new Map<string, [number, number]>();
  for (const { t } of tris) {
    if (t.some((v) => v >= n)) continue;
    for (const [a, b] of [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]]) edges.set(key(a, b), [Math.min(a, b), Math.max(a, b)]);
  }
  const length = ([a, b]: [number, number]) => Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y);
  const lengths = [...edges.values()].map(length).sort((x, y) => x - y);
  const cut = (lengths[Math.floor(lengths.length / 2)] ?? Infinity) * 2.2;
  return [...edges.values()].filter((e) => length(e) <= cut);
}

/** Hops from `from` to every relay (-1: unreachable). */
function hops(n: number, edges: [number, number][], from: number): number[] {
  const adj: number[][] = Array.from({ length: n }, () => []);
  for (const [a, b] of edges) { adj[a].push(b); adj[b].push(a); }
  const depth = new Array<number>(n).fill(-1);
  depth[from] = 0;
  const queue = [from];
  for (let q = 0; q < queue.length; q++) for (const v of adj[queue[q]]) if (depth[v] < 0) { depth[v] = depth[queue[q]] + 1; queue.push(v); }
  return depth;
}

function mesh(seed: number, w: number, h: number): Scene {
  const random = rng(seed);
  const n = Math.round(clamp((w * h) / 2600, 16, 120));
  const pts = spread(random, n, w, h);
  const edges = delaunay(pts);
  // fixed per relay: most answer, some late, a few never
  const states: Health[] = pts.map(() => { const q = random(); return q > 0.96 ? 'bad' : q > 0.84 ? 'warn' : 'ok'; });
  const floods = Array.from({ length: 3 }, (_, i) => {
    const origin = Math.floor(random() * n);
    return { origin, depth: hops(n, edges, origin), period: 7, offset: i * 2.4 + random() };
  });
  const spacing = Math.sqrt((w * h) / n);
  // each relay bobs around its spot: bounded, so a link never streaks across the frame
  const bob = pts.map(() => ({ fx: 0.25 + random() * 0.35, fy: 0.25 + random() * 0.35, px: random() * TAU, py: random() * TAU }));
  const amp = spacing * 0.08;
  const hop = 0.28;
  const late = (i: number) => (states[i] === 'warn' ? hop * 1.5 : 0);
  return {
    draw(ctx, w, h, s, c) {
      const at = pts.map((p, i) => [p.x + Math.sin(s * bob[i].fx + bob[i].px) * amp, p.y + Math.cos(s * bob[i].fy + bob[i].py) * amp] as const);
      const tone = (i: number) => (states[i] === 'bad' ? c.bad : states[i] === 'warn' ? c.warn : c.primary);
      const size = clamp(Math.min(w, h) / 220, 1, 1.8);
      ctx.lineWidth = 0.7;
      ctx.strokeStyle = rgba(c.primary, 0.1);
      ctx.beginPath();
      for (const [a, b] of edges) { ctx.moveTo(at[a][0], at[a][1]); ctx.lineTo(at[b][0], at[b][1]); }
      ctx.stroke();
      const glow = new Float32Array(n);
      for (const f of floods) {
        const t = (((s + f.offset) % f.period) + f.period) % f.period;
        ctx.lineWidth = 0.9;
        for (const [a0, b0] of edges) {
          const [a, b] = f.depth[a0] <= f.depth[b0] ? [a0, b0] : [b0, a0];
          if (f.depth[a] === f.depth[b] || f.depth[a] < 0 || states[a] === 'bad') continue;
          const k = (t - f.depth[a] * hop - late(a)) / hop;
          if (k < 0 || k > 4) continue;
          const kk = Math.min(1, k);
          ctx.strokeStyle = rgba(c.accent, k <= 1 ? 0.45 : 0.45 * (1 - (k - 1) / 3));
          ctx.beginPath(); ctx.moveTo(at[a][0], at[a][1]); ctx.lineTo(at[a][0] + (at[b][0] - at[a][0]) * kk, at[a][1] + (at[b][1] - at[a][1]) * kk); ctx.stroke();
        }
        ctx.lineWidth = 0.8;
        for (let i = 0; i < n; i++) {
          if (f.depth[i] < 0) continue;
          const k = t - f.depth[i] * hop - late(i);
          if (k >= 0 && k < 1.4) glow[i] = Math.max(glow[i], 1 - k / 1.4);
          if (k < 0 || k >= 0.9) continue;
          ctx.strokeStyle = rgba(tone(i), 0.45 * (1 - k / 0.9));
          ctx.beginPath(); ctx.arc(at[i][0], at[i][1], size * 2 + k * spacing * 0.35, 0, TAU); ctx.stroke();
        }
        // the publisher
        if (t < 1.2) {
          ctx.strokeStyle = rgba(c.accent, 0.55 * (1 - t / 1.2));
          ctx.beginPath(); ctx.arc(at[f.origin][0], at[f.origin][1], size * 3 + t * spacing * 0.6, 0, TAU); ctx.stroke();
        }
      }
      for (let i = 0; i < n; i++) {
        ctx.fillStyle = rgba(glow[i] > 0 ? tone(i) : c.primary, 0.32 + glow[i] * 0.38);
        ctx.beginPath(); ctx.arc(at[i][0], at[i][1], size * (1.25 + glow[i] * 0.6), 0, TAU); ctx.fill();
      }
    },
  };
}

function scene(kind: LoaderKind, seed: number, w: number, h: number): Scene {
  return kind === 'radar' ? radar(seed, w, h) : kind === 'field' ? field(seed) : mesh(seed, w, h);
}

/**
 * Draw a loader as the backdrop of `container` (absolutely positioned, under
 * its other content and the status line, deaf to the pointer). Returns `stop()`: it fades out over ~250ms and
 * removes the canvas; calling it again does nothing.
 */
export function startLoader(container: HTMLElement, options: LoaderOptions = {}): () => void {
  const kind = options.kind ?? forced.kind ?? LOADER_KINDS[Math.floor(Math.random() * LOADER_KINDS.length)];
  const seed = options.seed ?? forced.seed ?? Math.floor(Math.random() * 2 ** 31);
  const canvas = document.createElement('canvas');
  canvas.className = 'kit-loader';
  canvas.dataset.kind = kind;
  canvas.dataset.testid = 'loader';
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  container.prepend(canvas);
  container.classList.add('loading');

  const still = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  let colours = palette(container);
  let size = { w: 0, h: 0, dpr: 1 };
  let current: Scene | undefined;
  let frame = 0;
  let stopped = false;
  const started = performance.now();

  const draw = (s: number) => {
    if (!current || size.w === 0 || size.h === 0) return;
    ctx.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    current.draw(ctx, size.w, size.h, s, colours);
  };
  const now = () => (still ? WARM : WARM + (performance.now() - started) / 1000);
  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const dpr = Math.min(3, globalThis.devicePixelRatio || 1);
    if (w === size.w && h === size.h && dpr === size.dpr) return;
    size = { w, h, dpr };
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    current = scene(kind, seed, w, h);
    draw(now());
  };
  const tick = () => {
    if (stopped) return;
    draw(now());
    frame = requestAnimationFrame(tick);
  };

  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : undefined;
  observer?.observe(canvas);
  resize();
  // a theme change recolours it (theme.ts calls this at once with the colours now: skip that one)
  let first = true;
  const unfollow = onColours(() => {
    if (first) return void (first = false);
    colours = palette(container);
    draw(now());
  });
  if (!still) frame = requestAnimationFrame(tick);

  return () => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(frame);
    observer?.disconnect();
    unfollow();
    container.classList.remove('loading');
    if (!canvas.isConnected) return;
    canvas.classList.add('out');
    const remove = () => canvas.remove();
    canvas.addEventListener('transitionend', remove, { once: true });
    setTimeout(remove, 300);
  };
}
