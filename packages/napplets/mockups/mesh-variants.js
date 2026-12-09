// Mesh loader variants (mockups/mesh.html). Each is a loader Scene as in
// kit/loader.ts: built once from (seed, w, h), drawn from the clock `s` alone
// (no state between frames, so the reduced-motion still frame works), coloured
// from the theme palette. The approved one moves into kit/loader.ts as mesh().
//
// The current mesh is four hubs firing at every node in range: hub and spoke.
// These all build one graph between neighbours and move traffic over it hop
// by hop, which is what a relay mesh looks like.

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const rgba = ([r, g, b], a) => `rgba(${r},${g},${b},${clamp(a, 0, 1).toFixed(3)})`;
const mod = (a, n) => ((a % n) + n) % n;

function rng(seed) {
  let state = (Math.abs(Math.floor(seed)) % 2147483646) + 1;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

/** Evenly spread points (best-candidate sampling), in pixels, kept off the edges a little. */
function spread(random, n, w, h, pad = 0.04) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    let best = null, bestD = -1;
    for (let c = 0; c < 12; c++) {
      const x = (pad + random() * (1 - 2 * pad)) * w, y = (pad + random() * (1 - 2 * pad)) * h;
      let d = Infinity;
      for (const p of pts) d = Math.min(d, (p.x - x) ** 2 + (p.y - y) ** 2);
      if (d > bestD) { bestD = d; best = { x, y }; }
    }
    pts.push(best);
  }
  return pts;
}

/** Bowyer–Watson: the Delaunay edges of the points, with the long hull slivers dropped. */
function delaunay(pts) {
  const big = 1e5;
  const all = [...pts, { x: -big, y: -big }, { x: big * 2, y: -big }, { x: 0, y: big * 2 }];
  const n = pts.length;
  let tris = [[n, n + 1, n + 2]];
  const circ = ([a, b, c]) => {
    const A = all[a], B = all[b], C = all[c];
    const d = 2 * (A.x * (B.y - C.y) + B.x * (C.y - A.y) + C.x * (A.y - B.y));
    const ux = ((A.x ** 2 + A.y ** 2) * (B.y - C.y) + (B.x ** 2 + B.y ** 2) * (C.y - A.y) + (C.x ** 2 + C.y ** 2) * (A.y - B.y)) / d;
    const uy = ((A.x ** 2 + A.y ** 2) * (C.x - B.x) + (B.x ** 2 + B.y ** 2) * (A.x - C.x) + (C.x ** 2 + C.y ** 2) * (B.x - A.x)) / d;
    return { x: ux, y: uy, r: (A.x - ux) ** 2 + (A.y - uy) ** 2 };
  };
  let circles = tris.map(circ);
  for (let i = 0; i < n; i++) {
    const p = all[i];
    const bad = [], keep = [], keepC = [];
    tris.forEach((t, j) => {
      if ((p.x - circles[j].x) ** 2 + (p.y - circles[j].y) ** 2 < circles[j].r) bad.push(t);
      else { keep.push(t); keepC.push(circles[j]); }
    });
    const count = new Map();
    for (const t of bad) for (const [a, b] of [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]]) {
      const k = a < b ? `${a},${b}` : `${b},${a}`;
      count.set(k, (count.get(k) ?? 0) + 1);
    }
    for (const [k, c] of count) {
      if (c !== 1) continue;
      const [a, b] = k.split(',').map(Number);
      const t = [a, b, i];
      keep.push(t); keepC.push(circ(t));
    }
    tris = keep; circles = keepC;
  }
  tris = tris.filter((t) => t.every((v) => v < n));
  const edges = new Map();
  for (const t of tris) for (const [a, b] of [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]]) {
    const k = a < b ? `${a},${b}` : `${b},${a}`;
    if (!edges.has(k)) edges.set(k, [Math.min(a, b), Math.max(a, b)]);
  }
  const len = ([a, b]) => Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y);
  const lens = [...edges.values()].map(len).sort((a, b) => a - b);
  const cut = lens[Math.floor(lens.length / 2)] * 2.2;
  const kept = [...edges.values()].filter((e) => len(e) <= cut);
  const keptKeys = new Set(kept.map(([a, b]) => `${a},${b}`));
  const faces = tris.filter((t) => [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]].every(([a, b]) => keptKeys.has(a < b ? `${a},${b}` : `${b},${a}`)));
  return { edges: kept, faces };
}

function adjacency(n, edges) {
  const adj = Array.from({ length: n }, () => []);
  edges.forEach(([a, b], i) => { adj[a].push([b, i]); adj[b].push([a, i]); });
  return adj;
}

/** Random walks over the graph, no immediate backtracking: packets hopping relay to relay. */
function walks(random, adj, count, hops) {
  return Array.from({ length: count }, () => {
    let at = Math.floor(random() * adj.length), prev = -1;
    const path = [at];
    for (let i = 0; i < hops; i++) {
      const next = adj[at].filter(([v]) => v !== prev);
      if (next.length === 0) break;
      prev = at;
      at = next[Math.floor(random() * next.length)][0];
      path.push(at);
    }
    return { path, period: path.length * 0.32 + 2 + random() * 5, offset: random() * 20, hop: 0.24 + random() * 0.12 };
  });
}

function bfs(adj, from) {
  const depth = new Array(adj.length).fill(-1);
  depth[from] = 0;
  const q = [from];
  while (q.length) { const u = q.shift(); for (const [v] of adj[u]) if (depth[v] < 0) { depth[v] = depth[u] + 1; q.push(v); } }
  return depth;
}

/** Each node bobs around its anchor: bounded, so edges never streak across the frame. */
function wobble(random, pts, amp) {
  const m = pts.map(() => ({ fx: 0.25 + random() * 0.35, fy: 0.25 + random() * 0.35, px: random() * TAU, py: random() * TAU }));
  return (s) => pts.map((p, i) => [p.x + Math.sin(s * m[i].fx + m[i].px) * amp, p.y + Math.cos(s * m[i].fy + m[i].py) * amp]);
}

/** Fixed per relay: most answer, some slowly, a few not at all. */
const health = (random, n) => Array.from({ length: n }, () => { const q = random(); return q > 0.96 ? 'bad' : q > 0.84 ? 'warn' : 'ok'; });
const tone = (c, h) => (h === 'bad' ? c.bad : h === 'warn' ? c.warn : c.primary);

function packetsDraw(ctx, at, list, s, c, size, trail = 2) {
  for (const wk of list) {
    const t = mod(s + wk.offset, wk.period);
    const hopF = t / wk.hop;
    const i = Math.floor(hopF);
    if (i >= wk.path.length - 1) continue;
    const f = hopF - i;
    // the trail: the last few hops, fading
    for (let j = Math.max(0, i - trail); j <= i; j++) {
      const [ax, ay] = at[wk.path[j]], [bx, by] = at[wk.path[j + 1]];
      const k = j === i ? f : 1;
      const a = j === i ? 0.75 : 0.5 * (1 - (i - j - 1 + f) / trail);
      ctx.strokeStyle = rgba(c.accent, a);
      ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax + (bx - ax) * k, ay + (by - ay) * k); ctx.stroke();
    }
    const [ax, ay] = at[wk.path[i]], [bx, by] = at[wk.path[i + 1]];
    ctx.fillStyle = rgba(c.accent, 1);
    ctx.beginPath(); ctx.arc(ax + (bx - ax) * f, ay + (by - ay) * f, size * 1.5, 0, TAU); ctx.fill();
  }
}

// ---------------------------------------------------------------- A: gossip
// A Delaunay mesh. Every few seconds a relay publishes and the event floods
// out hop by hop: each link lights as the wave crosses it, each relay flashes
// as it is reached, green, amber (late) or red (never answers).
export function gossip(seed, w, h) {
  const random = rng(seed);
  const n = Math.round(clamp((w * h) / 2600, 14, 120));
  const pts = spread(random, n, w, h, -0.05);
  const { edges } = delaunay(pts);
  const adj = adjacency(n, edges);
  const states = health(random, n);
  const floods = Array.from({ length: 3 }, (_, i) => { const o = Math.floor(random() * n); return { depth: bfs(adj, o), origin: o, period: 7, offset: i * 2.4 + random() }; });
  const spacing = Math.sqrt((w * h) / n);
  const pos = wobble(random, pts, spacing * 0.08);
  const hop = 0.28;
  return {
    draw(ctx, w, h, s, c) {
      const at = pos(s);
      const size = clamp(Math.min(w, h) / 220, 1, 1.8);
      ctx.lineWidth = 0.7;
      ctx.strokeStyle = rgba(c.primary, 0.14);
      ctx.beginPath();
      for (const [a, b] of edges) { ctx.moveTo(at[a][0], at[a][1]); ctx.lineTo(at[b][0], at[b][1]); }
      ctx.stroke();
      const glow = new Float32Array(n);
      for (const f of floods) {
        const t = mod(s + f.offset, f.period);
        for (const [a0, b0] of edges) {
          let a = a0, b = b0;
          if (f.depth[a] === f.depth[b]) continue;
          if (f.depth[a] > f.depth[b]) [a, b] = [b, a];
          if (states[a] === 'bad') continue; // a dead relay passes nothing on
          const start = f.depth[a] * hop + (states[a] === 'warn' ? hop * 1.5 : 0);
          const k = (t - start) / hop;
          if (k < 0 || k > 4) continue;
          const [ax, ay] = at[a], [bx, by] = at[b];
          const kk = Math.min(1, k);
          ctx.strokeStyle = rgba(c.accent, k <= 1 ? 0.85 : 0.85 * (1 - (k - 1) / 3));
          ctx.lineWidth = 1.1;
          ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax + (bx - ax) * kk, ay + (by - ay) * kk); ctx.stroke();
        }
        for (let i = 0; i < n; i++) {
          const arrive = f.depth[i] * hop + (states[i] === 'warn' ? hop * 1.5 : 0);
          const k = t - arrive;
          if (k >= 0 && k < 1.4) glow[i] = Math.max(glow[i], 1 - k / 1.4);
          if (k >= 0 && k < 0.9) {
            ctx.strokeStyle = rgba(tone(c, states[i]), 0.9 * (1 - k / 0.9));
            ctx.lineWidth = 1;
            ctx.beginPath(); ctx.arc(at[i][0], at[i][1], size * 2 + k * spacing * 0.35, 0, TAU); ctx.stroke();
          }
        }
        // the publisher
        const k = t;
        if (k < 1.2) {
          ctx.strokeStyle = rgba(c.accent, 1 - k / 1.2);
          ctx.beginPath(); ctx.arc(at[f.origin][0], at[f.origin][1], size * 3 + k * spacing * 0.6, 0, TAU); ctx.stroke();
        }
      }
      for (let i = 0; i < n; i++) {
        ctx.fillStyle = rgba(glow[i] > 0 ? tone(c, states[i]) : c.primary, 0.4 + glow[i] * 0.6);
        ctx.beginPath(); ctx.arc(at[i][0], at[i][1], size * (1.3 + glow[i] * 0.9), 0, TAU); ctx.fill();
      }
    },
  };
}

// ---------------------------------------------------------------- B: plexus
// Relays drift a little around their spots; every pair close enough is linked,
// fading with distance, so the mesh breathes. Packets hop along it relay to
// relay with a short trail.
export function plexus(seed, w, h) {
  const random = rng(seed);
  const n = Math.round(clamp((w * h) / 2000, 18, 150));
  const pts = spread(random, n, w, h, 0);
  const spacing = Math.sqrt((w * h) / n);
  const reach = spacing * 1.75;
  const edges = [];
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) if (Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y) < reach * 0.9) edges.push([a, b]);
  const adj = adjacency(n, edges);
  const pos = wobble(random, pts, spacing * 0.22);
  const list = walks(random, adj, Math.round(clamp(n / 5, 4, 22)), 9);
  const states = health(random, n);
  return {
    draw(ctx, w, h, s, c) {
      const at = pos(s);
      const size = clamp(Math.min(w, h) / 220, 1, 1.8);
      ctx.lineWidth = 0.7;
      for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
        const d = Math.hypot(at[a][0] - at[b][0], at[a][1] - at[b][1]);
        if (d > reach) continue;
        ctx.strokeStyle = rgba(c.primary, 0.26 * (1 - d / reach) ** 1.3);
        ctx.beginPath(); ctx.moveTo(at[a][0], at[a][1]); ctx.lineTo(at[b][0], at[b][1]); ctx.stroke();
      }
      packetsDraw(ctx, at, list, s, c, size, 3);
      for (let i = 0; i < n; i++) {
        ctx.fillStyle = rgba(tone(c, states[i]), states[i] === 'ok' ? 0.55 : 0.8);
        ctx.beginPath(); ctx.arc(at[i][0], at[i][1], size * 1.3, 0, TAU); ctx.fill();
      }
    },
  };
}

// ---------------------------------------------------------------- C: lattice
// A jittered triangular lattice, like a woven net: calm and regular. Packets
// walk it with trails; each relay they pass through pulses.
export function lattice(seed, w, h) {
  const random = rng(seed);
  const step = clamp(Math.sqrt((w * h) / 110), 26, 70);
  const rows = Math.ceil(h / (step * 0.866)) + 2, cols = Math.ceil(w / step) + 2;
  const pts = [], idx = [];
  for (let r = 0; r < rows; r++) {
    idx.push([]);
    for (let q = 0; q < cols; q++) {
      idx[r].push(pts.length);
      pts.push({ x: (q - 0.5 + (r % 2) * 0.5) * step + (random() - 0.5) * step * 0.35, y: (r - 0.5) * step * 0.866 + (random() - 0.5) * step * 0.35 });
    }
  }
  const edges = [];
  for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
    const a = idx[r][q];
    if (q + 1 < cols) edges.push([a, idx[r][q + 1]]);
    if (r + 1 < rows) {
      const off = r % 2;
      if (q + off - 1 >= 0 && q + off - 1 < cols) edges.push([a, idx[r + 1][q + off - 1]]);
      if (q + off < cols) edges.push([a, idx[r + 1][q + off]]);
    }
  }
  const n = pts.length;
  const adj = adjacency(n, edges);
  const pos = wobble(random, pts, step * 0.07);
  const list = walks(random, adj, Math.round(clamp(n / 6, 4, 26)), 10);
  const states = health(random, n);
  return {
    draw(ctx, w, h, s, c) {
      const at = pos(s);
      const size = clamp(Math.min(w, h) / 220, 1, 1.8);
      ctx.lineWidth = 0.7;
      ctx.strokeStyle = rgba(c.primary, 0.15);
      ctx.beginPath();
      for (const [a, b] of edges) { ctx.moveTo(at[a][0], at[a][1]); ctx.lineTo(at[b][0], at[b][1]); }
      ctx.stroke();
      packetsDraw(ctx, at, list, s, c, size, 2);
      // relays pulse as a packet lands on them
      const pulse = new Float32Array(n);
      for (const wk of list) {
        const t = mod(s + wk.offset, wk.period);
        const i = Math.floor(t / wk.hop);
        for (let j = 1; j <= Math.min(i, wk.path.length - 1); j++) {
          const k = t - j * wk.hop;
          if (k < 0.8) pulse[wk.path[j]] = Math.max(pulse[wk.path[j]], 1 - k / 0.8);
        }
      }
      for (let i = 0; i < n; i++) {
        ctx.fillStyle = rgba(pulse[i] > 0 ? tone(c, states[i]) : c.primary, 0.42 + pulse[i] * 0.58);
        ctx.beginPath(); ctx.arc(at[i][0], at[i][1], size * (1.2 + pulse[i]), 0, TAU); ctx.fill();
        if (pulse[i] > 0) {
          ctx.strokeStyle = rgba(tone(c, states[i]), pulse[i] * 0.8);
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.arc(at[i][0], at[i][1], size * 2 + (1 - pulse[i]) * step * 0.3, 0, TAU); ctx.stroke();
        }
      }
    },
  };
}

// ---------------------------------------------------------------- D: routes
// A triangulated mesh with faint faces. Requests travel shortest paths between
// two relays across several hops; the route lights up end to end, then the
// answer comes back and the endpoints ring.
export function routes(seed, w, h) {
  const random = rng(seed);
  const n = Math.round(clamp((w * h) / 3000, 12, 110));
  const pts = spread(random, n, w, h, -0.05);
  const { edges, faces } = delaunay(pts);
  const adj = adjacency(n, edges);
  const spacing = Math.sqrt((w * h) / n);
  const pos = wobble(random, pts, spacing * 0.07);
  const faceTone = faces.map(() => random());
  const path = (from, to) => {
    const prev = new Array(n).fill(-1); prev[from] = from;
    const q = [from];
    while (q.length) { const u = q.shift(); if (u === to) break; for (const [v] of adj[u]) if (prev[v] < 0) { prev[v] = u; q.push(v); } }
    if (prev[to] < 0) return [from];
    const out = [to];
    while (out[0] !== from) out.unshift(prev[out[0]]);
    return out;
  };
  const list = Array.from({ length: Math.round(clamp(n / 10, 3, 10)) }, () => {
    const a = Math.floor(random() * n);
    let b = Math.floor(random() * n);
    for (let tries = 0; tries < 20 && Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y) < Math.min(w, h) * 0.45; tries++) b = Math.floor(random() * n);
    const p = path(a, b);
    const hop = 0.2;
    return { path: p, hop, period: p.length * hop * 2 + 1.6 + random() * 3, offset: random() * 15 };
  });
  return {
    draw(ctx, w, h, s, c) {
      const at = pos(s);
      const size = clamp(Math.min(w, h) / 220, 1, 1.8);
      faces.forEach(([a, b, d], i) => {
        const v = 0.5 + 0.5 * Math.sin(s * 0.6 + faceTone[i] * TAU);
        ctx.fillStyle = rgba(c.primary, 0.015 + v * 0.035);
        ctx.beginPath(); ctx.moveTo(at[a][0], at[a][1]); ctx.lineTo(at[b][0], at[b][1]); ctx.lineTo(at[d][0], at[d][1]); ctx.fill();
      });
      ctx.lineWidth = 0.7;
      ctx.strokeStyle = rgba(c.primary, 0.15);
      ctx.beginPath();
      for (const [a, b] of edges) { ctx.moveTo(at[a][0], at[a][1]); ctx.lineTo(at[b][0], at[b][1]); }
      ctx.stroke();
      for (const r of list) {
        const L = r.path.length - 1;
        if (L < 1) continue;
        const t = mod(s + r.offset, r.period);
        const out = L * r.hop;
        // out: the request extends the lit route; back: the answer returns along it
        const head = t < out ? t / r.hop : L;
        const back = t >= out ? (t - out) / r.hop : -1;
        const fade = back > L ? 1 - (back - L) / 4 : 1;
        if (fade <= 0) continue;
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = rgba(c.accent, 0.6 * fade);
        ctx.beginPath();
        ctx.moveTo(at[r.path[0]][0], at[r.path[0]][1]);
        for (let j = 0; j < Math.min(L, Math.ceil(head)); j++) {
          const k = Math.min(1, head - j);
          const [ax, ay] = at[r.path[j]], [bx, by] = at[r.path[j + 1]];
          ctx.lineTo(ax + (bx - ax) * k, ay + (by - ay) * k);
        }
        ctx.stroke();
        let px, py;
        if (back < 0) {
          const j = Math.min(L - 1, Math.floor(head)), k = head - j;
          const [ax, ay] = at[r.path[j]], [bx, by] = at[r.path[j + 1]];
          px = ax + (bx - ax) * k; py = ay + (by - ay) * k;
        } else if (back <= L) {
          const j = Math.min(L - 1, Math.floor(back)), k = back - j;
          const [ax, ay] = at[r.path[L - j]], [bx, by] = at[r.path[L - j - 1]];
          px = ax + (bx - ax) * k; py = ay + (by - ay) * k;
        }
        if (px !== undefined) {
          ctx.fillStyle = rgba(back < 0 ? c.accent : c.primary, 1);
          ctx.beginPath(); ctx.arc(px, py, size * 1.6, 0, TAU); ctx.fill();
        }
        for (const [end, when] of [[r.path[L], t - out], [r.path[0], t - out * 2]]) {
          if (when < 0 || when > 1) continue;
          ctx.strokeStyle = rgba(c.primary, 1 - when);
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.arc(at[end][0], at[end][1], size * 2 + when * spacing * 0.4, 0, TAU); ctx.stroke();
        }
      }
      for (let i = 0; i < n; i++) {
        ctx.fillStyle = rgba(c.primary, 0.5);
        ctx.beginPath(); ctx.arc(at[i][0], at[i][1], size * 1.3, 0, TAU); ctx.fill();
      }
    },
  };
}

// ---------------------------------------------------------------- now: the current mesh, for comparison
export function current(seed, w, h) {
  const random = rng(seed);
  const count = Math.round(clamp((w * h) / 1300, 30, 160));
  const nodes = Array.from({ length: count }, () => ({ x: random(), y: random(), vx: (random() - 0.5) * 0.02, vy: (random() - 0.5) * 0.02 }));
  const hubs = nodes.slice(0, 4);
  const links = hubs.map(() => nodes.map(() => ({ period: 3 + random() * 9, offset: random() * 12 })));
  const flight = 1.2;
  return {
    draw(ctx, w, h, s, c) {
      const m = Math.hypot(w, h) / 2;
      const at = nodes.map((n) => [mod(n.x + n.vx * s, 1) * w, mod(n.y + n.vy * s, 1) * h]);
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
          const k = mod(s + offset, period) / flight;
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

export const VARIANTS = { current, gossip, plexus, lattice, routes };
