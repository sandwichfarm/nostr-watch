// The loader: one canvas filling the body, edge to edge, until the first
// data paints. One of three scenes is picked at random per load, each about
// relays being watched:
//   radar  rings and a sweeping beam; relays blip where it passes and fade
//   field  a dot grid; pings ripple out from a few monitors, and each dot
//          flashes green, amber or red as the wave reaches it
//   mesh   drifting relay nodes; monitor hubs fire packets along their links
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

function mesh(seed: number, w: number, h: number): Scene {
  const random = rng(seed);
  const count = Math.round(clamp((w * h) / 1300, 30, 160));
  const nodes = Array.from({ length: count }, () => ({ x: random(), y: random(), vx: (random() - 0.5) * 0.02, vy: (random() - 0.5) * 0.02 }));
  const hubs = nodes.slice(0, 4);
  // each hub→node link fires a packet once a period: no state, so any frame can be drawn on its own
  const links = hubs.map(() => nodes.map(() => ({ period: 3 + random() * 9, offset: random() * 12 })));
  const flight = 1.2;
  return {
    draw(ctx, w, h, s, c) {
      const m = Math.hypot(w, h) / 2;
      const at = nodes.map((n) => [(((n.x + n.vx * s) % 1) + 1) % 1 * w, (((n.y + n.vy * s) % 1) + 1) % 1 * h] as const);
      const small = clamp(Math.min(w, h) / 200, 1, 1.6);
      ctx.lineWidth = 0.6;
      hubs.forEach((_, hi) => {
        const [hx, hy] = at[hi];
        nodes.forEach((__, ni) => {
          if (ni === hi) return;
          const [nx, ny] = at[ni];
          if (Math.hypot(hx - nx, hy - ny) > m * 0.55) return;
          ctx.strokeStyle = rgba(c.primary, 0.16);
          ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(nx, ny); ctx.stroke();
          const { period, offset } = links[hi][ni];
          const k = (((s + offset) % period) + period) % period / flight;
          if (k > 1.6) return;
          const kk = Math.min(1, k);
          ctx.fillStyle = rgba(c.accent, 1);
          ctx.beginPath(); ctx.arc(hx + (nx - hx) * kk, hy + (ny - hy) * kk, small * 1.4, 0, TAU); ctx.fill();
          if (k > 1) {
            ctx.strokeStyle = rgba(c.primary, 1.6 - k);
            ctx.beginPath(); ctx.arc(nx, ny, 2 + (k - 1) * 16, 0, TAU); ctx.stroke();
          }
        });
      });
      nodes.forEach((_, i) => {
        const hub = i < hubs.length;
        ctx.fillStyle = rgba(hub ? c.accent : c.primary, hub ? 1 : 0.55);
        ctx.beginPath(); ctx.arc(at[i][0], at[i][1], hub ? small * 2.6 : small * 1.25, 0, TAU); ctx.fill();
      });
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
