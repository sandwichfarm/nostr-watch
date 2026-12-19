// fluid: a slow, curling flow (domain-warped noise, advected over time) seen through the brand's pixel grid. The
// canvas draws one pixel per grid cell and is scaled up crisp, and a grid of 1 px gaps in the page colour sits over
// it, so the flow reads as cells of a board lighting and dimming. One small fragment shader; per frame, one uniform.
import { DoubleSide, Mesh, NormalBlending, PlaneGeometry, ShaderMaterial, Vector2, Vector3 } from 'three'
import { stage, type Built } from './loader-gl'
import type { Palette, SceneHandle, SceneOpts } from './index'

/** css px per grid cell (the gap is 1 px of it) */
export const CELL = 7

const vec = ([r, g, b]: readonly number[]) => new Vector3(r! / 255, g! / 255, b! / 255)

const VS = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`

const FS = /* glsl */ `
uniform float uTime;
uniform vec2 uGrid;
uniform float uSeed;
uniform vec3 uA;
uniform vec3 uB;
uniform float uAlpha;
varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7)) + uSeed) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return v;
}
void main() {
  // one fragment per cell: sample the cell's centre, in a field about 30 cells to a unit
  vec2 p = (floor(vUv * uGrid) + 0.5) / 30.0;
  float t = uTime * 0.07;
  vec2 q = vec2(fbm(p + vec2(0.0, t)), fbm(p + vec2(5.2, 1.3) - t));
  vec2 r = vec2(fbm(p + 2.6 * q + vec2(1.7, 9.2) + 0.9 * t), fbm(p + 2.6 * q + vec2(8.3, 2.8) - 0.7 * t));
  float f = fbm(p + 2.8 * r);
  float d = smoothstep(0.42, 0.9, f);
  // where the flow curls hardest it shifts toward the second colour
  vec3 col = mix(uA, uB, clamp(length(r - q) * 1.4, 0.0, 1.0));
  gl_FragColor = vec4(col, (0.035 + 0.26 * d * d) * uAlpha);
}`

function build(p: Palette, alpha: number, seed: number, w: number, h: number): Built {
  const geo = new PlaneGeometry(w, h)
  const mat = new ShaderMaterial({
    vertexShader: VS,
    fragmentShader: FS,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: NormalBlending,
    side: DoubleSide, // the y-down camera and the flip each reverse the winding
    uniforms: {
      uTime: { value: 0 },
      uGrid: { value: new Vector2(Math.floor(w / CELL), Math.floor(h / CELL)) },
      uSeed: { value: (seed % 1000) / 10 },
      uA: { value: vec(p.primary) },
      uB: { value: vec(p.live) },
      uAlpha: { value: alpha * (p.light ? 1.15 : 1) },
    },
  })
  const quad = new Mesh(geo, mat)
  // the camera is y-down in css px: centre the plane and flip it so uv.y grows downwards too
  quad.position.set(w / 2, h / 2, 0)
  quad.scale.set(1, -1, 1)
  quad.frustumCulled = false
  return {
    objects: [quad],
    resize() {},
    tick(t) {
      mat.uniforms.uTime!.value = t
    },
    dispose() {
      geo.dispose()
      mat.dispose()
    },
  }
}

export function mount(host: HTMLElement, opts: SceneOpts): SceneHandle {
  let canvas: HTMLCanvasElement | null = null
  const handle = stage(
    host,
    opts,
    (w, h) => {
      // one canvas pixel per cell, scaled up crisp to exactly CELL css px (whole cells only)
      canvas ??= host.querySelector('canvas')
      if (canvas)
        Object.assign(canvas.style, {
          width: `${Math.floor(w / CELL) * CELL}px`,
          height: `${Math.floor(h / CELL) * CELL}px`,
          imageRendering: 'pixelated',
        })
      return build(opts.palette, opts.alpha, opts.seed, w, h)
    },
    () => 1 / CELL,
  )
  // the grid: 1 px gaps in the page colour between the cells
  const grid = host.ownerDocument.createElement('div')
  const line = 'var(--bg)'
  Object.assign(grid.style, {
    position: 'absolute',
    inset: '0',
    backgroundImage: `linear-gradient(to right, ${line} 1px, transparent 1px), linear-gradient(to bottom, ${line} 1px, transparent 1px)`,
    backgroundSize: `${CELL}px ${CELL}px`,
  })
  host.append(grid)
  return {
    destroy() {
      handle.destroy()
      grid.remove()
    },
    probe: handle.probe,
  }
}
