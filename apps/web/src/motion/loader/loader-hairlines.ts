// hairlines: fibre. Bundles of 1 px hairlines route across the screen through relay nodes, fanning out between
// them and pinching together at each one; now and then a ping rides a fibre (the globe napplet's fibre pulses),
// and the nodes are the 3×3 board mark at pixel scale. The paths are laid out once on the CPU; the sway, the pings
// and the nodes' glow are computed on the GPU, so each frame only sets a time uniform.
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  LineSegments,
  NormalBlending,
  Points,
  ShaderMaterial,
  Vector3,
} from 'three'
import { stage, type Built } from './loader-gl'
import type { Palette, SceneHandle, SceneOpts } from './index'

/** deterministic layout (the napplets' loader rng) */
export function rng(seed: number): () => number {
  let s = (Math.abs(Math.floor(seed)) % 2147483646) + 1
  return () => (s = (s * 16807) % 2147483647) / 2147483647
}

const vec = ([r, g, b]: readonly number[]) => new Vector3(r! / 255, g! / 255, b! / 255)

const LINE_VS = /* glsl */ `
attribute float aS;
attribute float aFan;
attribute vec4 aSeed;
uniform float uTime;
uniform float uAmp;
varying float vS;
varying vec4 vSeed;
void main() {
  vS = aS;
  vSeed = aSeed;
  vec3 p = position;
  // between nodes the fibre sways; at a node (aFan 0) it is pinned
  p.y += aFan * uAmp * sin(uTime * (0.35 + aSeed.z * 0.5) + aSeed.y * 6.2831 + p.x * 0.004);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`

const LINE_FS = /* glsl */ `
uniform float uTime;
uniform vec3 uBase;
uniform vec3 uPing;
uniform float uAlpha;
uniform float uPingAlpha;
varying float vS;
varying vec4 vSeed;
void main() {
  // one ping per pinging fibre, a short bright head with a fading tail
  float period = 5.0 + vSeed.z * 6.0;
  float head = fract(uTime / period + vSeed.y) * 1.6 - 0.3;
  float d = head - vS;
  float ping = vSeed.w > 0.72 ? smoothstep(0.16, 0.0, d) * step(0.0, d) : 0.0;
  float edge = smoothstep(0.0, 0.06, vS) * smoothstep(1.0, 0.94, vS);
  vec3 col = mix(uBase, uPing, ping);
  gl_FragColor = vec4(col, edge * (uAlpha + ping * uPingAlpha));
}`

// the 3×3 board mark: lit, lit, lit / lit, lit, highlight / lit, lit, unlit (ui/glyphs.ts › GRIDS.mark, the first
// row's middle cell unlit as in the mark), drawn in a point sprite at 1 px per unit with 1 px gaps
const NODE_VS = /* glsl */ `
attribute float aPhase;
uniform float uTime;
uniform float uSize;
varying float vGlow;
void main() {
  vGlow = 0.5 + 0.5 * sin(uTime * 0.9 + aPhase * 6.2831);
  gl_PointSize = uSize;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`

const NODE_FS = /* glsl */ `
uniform vec3 uBase;
uniform vec3 uHi;
uniform float uAlpha;
varying float vGlow;
void main() {
  vec2 g = floor(gl_PointCoord * 11.0);
  vec2 c = floor(g / 4.0);
  if (mod(g.x, 4.0) > 2.5 || mod(g.y, 4.0) > 2.5) discard;
  float i = c.y * 3.0 + c.x;
  float unlit = (i == 1.0 || i == 8.0) ? 1.0 : 0.0;
  float hi = i == 5.0 ? 1.0 : 0.0;
  vec3 col = mix(uBase, uHi, hi * vGlow);
  float a = uAlpha * (unlit > 0.5 ? 0.35 : 0.75 + 0.25 * vGlow);
  gl_FragColor = vec4(col, a);
}`

export type Layout = {
  nodes: { x: number; y: number }[]
  /** per line, its points (css px) and per point the fan weight (0 at a node, 1 midway) */
  lines: { pts: [number, number][]; fan: number[]; seed: [number, number, number, number] }[]
}

/** Lay out the relay nodes on a jittered grid and route each fibre through one node per column. */
export function layout(seed: number, w: number, h: number): Layout {
  const random = rng(seed)
  const cols = Math.max(3, Math.round(w / 240) + 2)
  const rows = Math.max(3, Math.round(h / 200) + 1)
  const dx = (w * 1.2) / (cols - 1)
  const dy = h / (rows - 1)
  const grid: { x: number; y: number }[][] = []
  for (let c = 0; c < cols; c++) {
    grid.push([])
    for (let r = 0; r < rows; r++)
      grid[c]!.push({
        x: -w * 0.1 + c * dx + (random() - 0.5) * dx * 0.35,
        y: r * dy + (random() - 0.5) * dy * 0.5,
      })
  }
  const count = Math.round(Math.min(220, Math.max(60, (w * h) / 7000)))
  const steps = 18 // points between two nodes
  const lines: Layout['lines'] = []
  for (let i = 0; i < count; i++) {
    let r = Math.floor(random() * rows)
    const spread = (random() - 0.5) * 2
    const pts: [number, number][] = []
    const fan: number[] = []
    for (let c = 0; c < cols - 1; c++) {
      const a = grid[c]![r]!
      const next = Math.min(rows - 1, Math.max(0, r + Math.round((random() - 0.5) * 2.2)))
      const b = grid[c + 1]![next]!
      const width = spread * dy * (0.25 + random() * 0.2)
      for (let k = c === 0 ? 0 : 1; k <= steps; k++) {
        const u = k / steps
        const e = u * u * (3 - 2 * u) // smoothstep: leaves and enters each node level
        const f = Math.sin(Math.PI * u)
        pts.push([a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * e + width * f])
        fan.push(f)
      }
      r = next
    }
    lines.push({ pts, fan, seed: [random(), random(), random(), random()] })
  }
  return { nodes: grid.flat(), lines }
}

function build(L: Layout, p: Palette, alpha: number, h: number): Built {
  // a hairline reads stronger on a light page: less alpha there
  const k = alpha * (p.light ? 0.85 : 1)
  let n = 0
  for (const l of L.lines) n += (l.pts.length - 1) * 2
  const pos = new Float32Array(n * 3)
  const s = new Float32Array(n)
  const fan = new Float32Array(n)
  const sd = new Float32Array(n * 4)
  let v = 0
  for (const l of L.lines) {
    const last = l.pts.length - 1
    for (let i = 0; i < last; i++)
      for (const j of [i, i + 1]) {
        pos.set([l.pts[j]![0], l.pts[j]![1], 0], v * 3)
        s[v] = j / last
        fan[v] = l.fan[j]!
        sd.set(l.seed, v * 4)
        v++
      }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(pos, 3))
  g.setAttribute('aS', new BufferAttribute(s, 1))
  g.setAttribute('aFan', new BufferAttribute(fan, 1))
  g.setAttribute('aSeed', new BufferAttribute(sd, 4))
  const lineMat = new ShaderMaterial({
    vertexShader: LINE_VS,
    fragmentShader: LINE_FS,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: p.light ? NormalBlending : AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uAmp: { value: Math.min(26, h / 30) },
      uBase: { value: vec(p.primary) },
      uPing: { value: vec(p.live) },
      uAlpha: { value: 0.07 * k },
      uPingAlpha: { value: 0.42 * k },
    },
  })
  const lines = new LineSegments(g, lineMat)
  lines.frustumCulled = false

  const ng = new BufferGeometry()
  ng.setAttribute('position', new BufferAttribute(new Float32Array(L.nodes.flatMap((q) => [q.x, q.y, 0])), 3))
  ng.setAttribute('aPhase', new BufferAttribute(new Float32Array(L.nodes.map((_, i) => (i * 0.618) % 1)), 1))
  const nodeMat = new ShaderMaterial({
    vertexShader: NODE_VS,
    fragmentShader: NODE_FS,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uSize: { value: 11 },
      uBase: { value: vec(p.primary) },
      uHi: { value: vec(p.live) },
      uAlpha: { value: 0.32 * k },
    },
  })
  const nodes = new Points(ng, nodeMat)
  nodes.frustumCulled = false
  return {
    objects: [lines, nodes],
    resize(_w, _h, dpr) {
      nodeMat.uniforms.uSize!.value = 11 * Math.max(1, Math.round(dpr))
    },
    tick(t) {
      lineMat.uniforms.uTime!.value = t
      nodeMat.uniforms.uTime!.value = t
    },
    dispose() {
      g.dispose()
      lineMat.dispose()
      ng.dispose()
      nodeMat.dispose()
    },
  }
}

export function mount(host: HTMLElement, opts: SceneOpts): SceneHandle {
  return stage(host, opts, (w, h) => build(layout(opts.seed, w, h), opts.palette, opts.alpha, h))
}
