// The globe in WebGL (three.js): a dark sphere with a graticule mesh and
// country lines, an atmosphere glow, fading report points, monitor beacons,
// and projectiles on great-circle arcs. Everything is drawn from bundled
// geometry; nothing is fetched.
//
// Geometry is kept as [longitude, latitude, radius] and put in space by the
// vertex shader (kit/globe/unroll.ts), so the globe and the flat map are the
// same lines, points and arcs, and one uniform unrolls the one into the other.
// The map repeats east and west: each layer is drawn once per world, as instances
// of one geometry, so what leaves one side of a world goes on into the next.

import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  InstancedBufferGeometry,
  LineSegments,
  LinearSRGBColorSpace,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  WebGLRenderer,
} from 'three';
import { WORLD_LINES, type LonLat } from '../geo.ts';
import { colours, onColours, type Colours } from '../theme.ts';
import { age, arcPoints, DEFAULT_GLOBE, nearest, pulseAt, reducedMotion, surfacePath, type Beacon, type Globe, type GlobeParams, type GlobePoint, type Projectile, type Ring } from './model.ts';
import { placeOf, reach, REPEATS, repeats, smoothstep, toPlace, turn, unroll, UNROLL_GLSL, type Vec3 } from './unroll.ts';
import { ViewControl } from './view.ts';

const POINTS_VERTEX = /* glsl */ `
  attribute float size;
  attribute float alpha;
  attribute vec3 tint;
  varying float vAlpha;
  varying vec3 vTint;
  uniform float pixelRatio;
  ${UNROLL_GLSL}
  void main() {
    vAlpha = alpha;
    vTint = tint;
    float lon = turn(position.x - centre) + repeat();
    if (abs(lon) > reach()) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    vec4 mv = modelViewMatrix * vec4(unroll(vec3(lon, position.yz)), 1.0);
    gl_PointSize = size * pixelRatio;
    gl_Position = projectionMatrix * mv;
  }
`;
const DOT_FRAGMENT = /* glsl */ `
  varying float vAlpha;
  varying vec3 vTint;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float core = smoothstep(0.5, 0.15, d);
    gl_FragColor = vec4(vTint, core * vAlpha);
  }
`;
const RING_FRAGMENT = /* glsl */ `
  varying float vAlpha;
  varying vec3 vTint;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float ring = smoothstep(0.5, 0.44, d) * smoothstep(0.34, 0.42, d);
    if (ring < 0.01) discard;
    gl_FragColor = vec4(vTint, ring * vAlpha);
  }
`;
// a line's longitude is taken from its segment's anchor, so a segment over the seam goes on into the next world
const LINE_VERTEX = /* glsl */ `
  attribute float anchor;
  varying float vLon;
  varying float vReach;
  ${UNROLL_GLSL}
  void main() {
    vLon = turn(anchor - centre) + turn(position.x - anchor) + repeat();
    vReach = reach();
    gl_Position = projectionMatrix * modelViewMatrix * vec4(unroll(vec3(vLon, position.yz)), 1.0);
  }
`;
const LINE_FRAGMENT = /* glsl */ `
  uniform vec3 color;
  uniform float opacity;
  uniform float flatness;
  varying float vLon;
  varying float vReach;
  void main() {
    if (flatness > 0.001 && abs(vLon) > vReach) discard;
    gl_FragColor = vec4(color, opacity);
    #include <colorspace_fragment>
  }
`;
// the surface itself, all the way round: its longitudes are already from the centre. Flat, it goes past the poles by a hair: it lies just under the map
const SURFACE_VERTEX = /* glsl */ `
  ${UNROLL_GLSL}
  void main() {
    gl_Position = projectionMatrix * modelViewMatrix * vec4(unroll(vec3(position.x * reach() / 3.141592653589793, position.y * (1.0 + 0.01 * flatness), position.z)), 1.0);
  }
`;
const SURFACE_FRAGMENT = /* glsl */ `
  uniform vec3 color;
  void main() {
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`;
const GLOW_VERTEX = /* glsl */ `
  varying vec3 vNormal;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const GLOW_FRAGMENT = /* glsl */ `
  uniform vec3 tint;
  uniform float strength;
  varying vec3 vNormal;
  void main() {
    // back faces of a 1.18R shell: 0 at its outer silhouette, 1 at the globe's limb (~0.53), so the halo fades out
    float rim = clamp(-dot(vNormal, vec3(0.0, 0.0, 1.0)) / 0.53, 0.0, 1.0);
    float i = pow(rim, 2.2) * 0.55;
    gl_FragColor = vec4(tint, i * strength);
  }
`;

const R = 1;
const MAX_POINTS = 6000;
const FOV = 32;
const HALF_FOV = Math.tan((FOV / 2) * (Math.PI / 180));

interface Uniforms {
  flatness: { value: number };
  centre: { value: number };
}

/** Draw `object` once per world: one on the globe, all of them once it unrolls. */
function repeated<T extends Points | LineSegments>(object: T, { flatness }: Uniforms): T {
  // its bounds are in longitude and latitude, not in space
  object.frustumCulled = false;
  object.onBeforeRender = () => {
    (object.geometry as InstancedBufferGeometry).instanceCount = flatness.value > 0 ? 2 * REPEATS + 1 : 1;
  };
  return object;
}

/** Line segments through `lines` of [lon, lat, radius] (radians). */
function segments(lines: Iterable<readonly Vec3[]>): InstancedBufferGeometry {
  const at: number[] = [];
  const anchors: number[] = [];
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]];
      at.push(...a, ...b);
      const anchor = a[0] + turn(b[0] - a[0]) / 2;
      anchors.push(anchor, anchor);
    }
  }
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(at), 3));
  geometry.setAttribute('anchor', new BufferAttribute(new Float32Array(anchors), 1));
  return geometry;
}

function lineMaterial(shared: Uniforms, opacity: number): ShaderMaterial {
  return new ShaderMaterial({ vertexShader: LINE_VERTEX, fragmentShader: LINE_FRAGMENT, uniforms: { ...shared, color: { value: new Color() }, opacity: { value: opacity } }, transparent: true, depthWrite: false });
}

function linesOf(geometry: BufferGeometry, material: ShaderMaterial, shared: Uniforms): LineSegments<BufferGeometry, ShaderMaterial> {
  return repeated(new LineSegments(geometry, material), shared);
}

/** `a` mixed toward `b` by `t`, in sRGB (3- or 6-digit hex). */
function mixHex(a: string, b: string, t: number): string {
  const rgb = (hex: string) => {
    const full = hex.length === 4 ? [...hex.slice(1)].map((ch) => ch + ch).join('') : hex.slice(1);
    return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
  };
  const [x, y] = [rgb(a), rgb(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
}

/** Whether this browser can give a WebGL context at all. */
export function webglAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

class PointLayer {
  readonly geometry = new InstancedBufferGeometry();
  readonly object: Points;
  private positions = new Float32Array(MAX_POINTS * 3);
  private sizes = new Float32Array(MAX_POINTS);
  private alphas = new Float32Array(MAX_POINTS);
  private tints = new Float32Array(MAX_POINTS * 3);

  constructor(fragment: string, pixelRatio: number, shared: Uniforms, additive = false) {
    this.geometry.setAttribute('position', new BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('size', new BufferAttribute(this.sizes, 1));
    this.geometry.setAttribute('alpha', new BufferAttribute(this.alphas, 1));
    this.geometry.setAttribute('tint', new BufferAttribute(this.tints, 3));
    this.geometry.setDrawRange(0, 0);
    const material = new ShaderMaterial({
      vertexShader: POINTS_VERTEX,
      fragmentShader: fragment,
      uniforms: { ...shared, pixelRatio: { value: pixelRatio } },
      transparent: true,
      depthWrite: false,
      blending: additive ? AdditiveBlending : undefined,
    });
    this.object = repeated(new Points(this.geometry, material), shared);
  }

  write(items: { at: [number, number, number]; size: number; alpha: number; color: Color }[]): void {
    const n = Math.min(MAX_POINTS, items.length);
    for (let i = 0; i < n; i++) {
      const { at, size, alpha, color } = items[i];
      this.positions.set(at, i * 3);
      this.sizes[i] = size;
      this.alphas[i] = alpha;
      this.tints.set([color.r, color.g, color.b], i * 3);
    }
    for (const name of ['position', 'size', 'alpha', 'tint']) (this.geometry.getAttribute(name) as BufferAttribute).needsUpdate = true;
    this.geometry.setDrawRange(0, n);
  }
}

export function createWebglGlobe(container: HTMLElement, initial: Partial<GlobeParams> = {}): Globe {
  let params: GlobeParams = { ...DEFAULT_GLOBE, ...initial };
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  const pixelRatio = Math.min(2, globalThis.devicePixelRatio || 1);
  renderer.setPixelRatio(pixelRatio);
  renderer.domElement.dataset.testid = 'globe';
  renderer.domElement.dataset.renderer = 'webgl';
  container.append(renderer.domElement);

  const scene = new Scene();
  const camera = new PerspectiveCamera(FOV, 1, 0.05, 200);
  const canvas = renderer.domElement;
  const shared: Uniforms = { flatness: { value: 0 }, centre: { value: 0 } };

  /** Everything on the surface: tilted as a globe, moved up and down as a map. */
  const earth = new Group();
  scene.add(earth);

  const surface = new PlaneGeometry(Math.PI * 2, Math.PI, 128, 64);
  const grid = surface.getAttribute('position') as BufferAttribute;
  for (let i = 0; i < grid.count; i++) grid.setZ(i, R * 0.998);
  const sphereMaterial = new ShaderMaterial({ vertexShader: SURFACE_VERTEX, fragmentShader: SURFACE_FRAGMENT, uniforms: { ...shared, color: { value: new Color() } }, side: DoubleSide });
  const sphere = new Mesh(surface, sphereMaterial);
  sphere.frustumCulled = false;
  earth.add(sphere);

  // graticule every 15°; none at the poles, where the map ends at the frame's edge
  const mesh: Vec3[][] = [];
  const along = (from: number, to: number) => Array.from({ length: (to - from) / 5 + 1 }, (_, i) => from + i * 5);
  for (let lon = -180; lon < 180; lon += 15) mesh.push(along(-90, 90).map((lat) => placeOf([lon, lat], 1.001)));
  for (let lat = -75; lat <= 75; lat += 15) mesh.push(along(-180, 180).map((lon) => placeOf([lon, lat], 1.001)));
  const meshMaterial = lineMaterial(shared, 0.16);
  const meshLines = linesOf(segments(mesh), meshMaterial, shared);
  earth.add(meshLines);

  const bordersMaterial = lineMaterial(shared, 0.75);
  const borderLines = linesOf(segments(WORLD_LINES.map((line) => line.map((at) => placeOf(at, 1.002)))), bordersMaterial, shared);
  earth.add(borderLines);

  const glowMaterial = new ShaderMaterial({
    vertexShader: GLOW_VERTEX,
    fragmentShader: GLOW_FRAGMENT,
    uniforms: { tint: { value: new Color() }, strength: { value: params.glow } },
    side: BackSide,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
  const glow = new Mesh(new SphereGeometry(R * 1.18, 64, 48), glowMaterial);
  scene.add(glow);

  const dots = new PointLayer(DOT_FRAGMENT, pixelRatio, shared);
  const rings = new PointLayer(RING_FRAGMENT, pixelRatio, shared);
  const beaconLayer = new PointLayer(RING_FRAGMENT, pixelRatio, shared);
  const beaconCores = new PointLayer(DOT_FRAGMENT, pixelRatio, shared);
  earth.add(dots.object, rings.object, beaconLayer.object, beaconCores.object);

  const arcs = new Group();
  earth.add(arcs);

  // the fibre network, faint, under fibre pulses (shown in fibre mode)
  const networkMaterial = lineMaterial(shared, 0.4);
  const networkLines = linesOf(segments([]), networkMaterial, shared);
  networkLines.visible = false;
  earth.add(networkLines);
  const heads = new PointLayer(DOT_FRAGMENT, pixelRatio, shared, true);
  earth.add(heads.object);

  let theme: Colours = colours();
  const c = { primary: new Color(), accent: new Color(), warn: new Color(0xffb000), bg: new Color() };
  const css = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
  const paintTheme = (next: Colours) => {
    theme = next;
    c.primary.set(next.primary);
    c.bg.set(next.background);
    c.accent.set(css('--accent', '#3ee8ff').startsWith('#') ? css('--accent', '#3ee8ff') : '#3ee8ff');
    c.warn.set(css('--warn', '#ffb000'));
    // mix in sRGB: a 4% lerp in linear space lifts the sphere to a washed grey
    (sphereMaterial.uniforms.color.value as Color).set(mixHex(next.background, next.text, 0.04));
    (meshMaterial.uniforms.color.value as Color).copy(c.primary);
    (networkMaterial.uniforms.color.value as Color).copy(c.accent);
    (bordersMaterial.uniforms.color.value as Color).copy(c.primary);
    (glowMaterial.uniforms.tint.value as Color).copy(c.primary);
  };
  const stopTheme = onColours(paintTheme);

  let fading: (GlobePoint & { tint?: Color })[] = [];
  let fixed: GlobePoint[] = [];
  let beacons: Beacon[] = [];
  const flights: (Projectile & { line: LineSegments<BufferGeometry, ShaderMaterial>; total: number; tint?: Color })[] = [];
  let landed: (Ring & { tint?: Color })[] = [];
  let pickHandler: ((id: string | null) => void) | null = null;
  let hoverHandler: ((id: string | null, x: number, y: number) => void) | null = null;
  const colorCache = new Map<string, Color>();
  const colourOf = (value: string) => {
    if (value === 'primary') return c.primary;
    if (value === 'accent') return c.accent;
    if (value === 'warn') return c.warn;
    let color = colorCache.get(value);
    if (!color) colorCache.set(value, (color = new Color(value)));
    return color;
  };
  const tints = new Map<string, Color>();
  /** A monitor's own hex colour as points show it (their shader writes colours unconverted); undefined for a theme colour. */
  const tintOf = (value: string | undefined): Color | undefined => {
    if (!value?.startsWith('#')) return undefined;
    let color = tints.get(value);
    if (!color) tints.set(value, (color = new Color().setStyle(value, LinearSRGBColorSpace)));
    return color;
  };

  let width = 0;
  let height = 1;
  /** How far the camera stands from the globe's centre, and from the map. */
  const globeDistance = () => Math.max(1.4, (1 + 3.2 / view.zoom) * (camera.aspect < 1 ? 0.95 / camera.aspect : 1));
  const mapDistance = () => height / 2 / view.mapScale() / HALF_FOV;
  const view: ViewControl = new ViewControl(
    canvas,
    {
      perPixel: () => (0.006 / view.zoom) * (1 - view.flatness) + (1 / view.mapScale()) * view.flatness,
      size: () => ({ width, height }),
      tap: (x, y) => pickHandler?.(pickAt(x, y)),
      hover(at) {
        const id = at && hoverHandler ? pickAt(at.x, at.y) : null;
        hoverHandler?.(id, at?.x ?? 0, at?.y ?? 0);
        return id !== null;
      },
    },
    params,
  );

  const resize = () => {
    const { clientWidth: w, clientHeight: h } = container;
    if (w === 0 || h === 0 || (w === width && h === height)) return;
    width = w;
    renderer.setSize(w, h, false);
    height = h;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(container);

  /** Put the camera and the surface where the view says. */
  function aim(): void {
    const f = view.flatness;
    const lat = (view.seen() * Math.PI) / 180;
    shared.flatness.value = f;
    shared.centre.value = (view.lon * Math.PI) / 180;
    // the globe turns about its centre; the sheet slides in its own plane, which ends at z = 0
    earth.rotation.x = lat * (1 - f);
    earth.position.set(0, -lat * f, -f);
    camera.position.set(0, 0, globeDistance() * (1 - f) + mapDistance() * f);
    // a globe's: the map has no edge
    const globe = 1 - smoothstep(0, 0.04, f);
    glow.visible = globe > 0;
    glowMaterial.uniforms.strength.value = params.glow * globe;
  }

  function pickAt(x: number, y: number): string | null {
    const rect = canvas.getBoundingClientRect();
    // as it is now, not as the last frame drew it
    resize();
    aim();
    earth.updateMatrixWorld();
    camera.updateMatrixWorld();
    return nearest(x - rect.left, y - rect.top, beacons, [...fixed, ...fading], (at) => {
      const [lon, lat, r] = placeOf(at);
      return repeats(lon - shared.centre.value, reach(view.flatness)).map((l) => {
        const placed = unroll(l, lat, r, view.flatness);
        const p = new Vector3(...placed.at).applyMatrix4(earth.matrixWorld);
        const front = new Vector3(...placed.normal).transformDirection(earth.matrixWorld).dot(camera.position.clone().sub(p).normalize()) > 0.02;
        const s = p.project(camera);
        return { x: ((s.x + 1) / 2) * rect.width, y: ((1 - s.y) / 2) * rect.height, front };
      });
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
    aim();
    meshLines.visible = params.mesh;
    borderLines.visible = params.borders;
    networkLines.visible = params.animation === 'fibre';

    const life = params.cooldown * 1000;
    fading = fading.filter((p) => age(p.born, now, life) < 1);
    const dotItems = [
      ...fixed.map((p) => ({ at: placeOf(p.at, 1.004), size: (p.size ?? params.pointSize) * 1.6, alpha: p.alpha ?? 0.9, color: (p.exact && tintOf(p.color)) || colourOf(p.color) })),
      ...fading.map((p) => {
        const a = 1 - age(p.born, now, life);
        return { at: placeOf(p.at, 1.005), size: (p.size ?? params.pointSize) * (1.2 + a * 1.4), alpha: 0.15 + 0.85 * a, color: p.tint ?? colourOf(p.color) };
      }),
    ];
    dots.write(dotItems);

    landed = landed.filter((r) => now - r.born < 1400);
    const ringItems = [
      ...landed.map((r) => {
        const t = (now - r.born) / 1400;
        return { at: placeOf(r.at, 1.006), size: 8 + t * 26, alpha: 1 - t, color: r.tint ?? colourOf(r.color) };
      }),
      ...fading
        .filter((p) => now - (p.born ?? 0) < 900)
        .map((p) => {
          const t = (now - (p.born ?? 0)) / 900;
          return { at: placeOf(p.at, 1.006), size: 6 + t * 22, alpha: 0.8 * (1 - t), color: c.accent };
        }),
    ];
    rings.write(ringItems);

    const beaconColour = (b: Beacon) => tintOf(b.color) ?? (b.selected ? c.warn : c.accent);
    beaconLayer.write(beacons.map((b) => ({ at: placeOf(b.at, 1.008), size: b.selected ? 26 : 15, alpha: 0.9, color: beaconColour(b) })));
    beaconCores.write(beacons.map((b) => ({ at: placeOf(b.at, 1.008), size: b.selected ? 9 : 6, alpha: 1, color: beaconColour(b) })));

    const headItems: { at: Vec3; size: number; alpha: number; color: Color }[] = [];
    for (let i = flights.length - 1; i >= 0; i--) {
      const f = flights[i];
      const t = Math.min(1, (now - f.fired) / f.duration);
      if (f.path) {
        // a pulse out along the fibre and back, paced by distance; it lands half way
        const pulse = pulseAt(f.path, t);
        f.line.geometry.setDrawRange(0, 2 * Math.max(1, pulse.lit - 1));
        f.line.material.uniforms.opacity.value = t < 1 ? 0.9 : Math.max(0, 0.9 - (now - f.fired - f.duration) / 1500);
        if (t < 1) headItems.push({ at: toPlace(pulse.head), size: params.pointSize * 2.6, alpha: 1, color: f.tint ?? colourOf(f.color) });
      } else {
        const shown = Math.max(2, Math.ceil(t * f.total));
        f.line.geometry.setDrawRange(0, 2 * (shown - 1));
        f.line.material.uniforms.opacity.value = t < 1 ? 0.85 : Math.max(0, 0.85 - (now - f.fired - f.duration) / 2500);
      }
      if ((f.path ? t >= 0.5 : t >= 1) && !f.landed) {
        f.landed = true;
        landed.push({ at: f.to, color: f.color, born: now, tint: f.tint });
        fading.push({ id: f.id ?? '', at: f.to, color: f.color, born: now, tint: f.tint });
        f.onLand?.();
      }
      if (f.line.material.uniforms.opacity.value <= 0) {
        arcs.remove(f.line);
        f.line.geometry.dispose();
        f.line.material.dispose();
        flights.splice(i, 1);
      }
    }
    heads.write(headItems);
    renderer.render(scene, camera);
  }
  resize();
  aim();
  frame = requestAnimationFrame(tick);

  return {
    kind: 'webgl',
    setParams(next) {
      params = { ...params, ...next };
      view.apply(next);
    },
    flash(point) {
      fading.push({ ...point, born: point.born ?? performance.now() });
      if (fading.length > MAX_POINTS / 2) fading.splice(0, fading.length - MAX_POINTS / 2);
    },
    setPoints(points) {
      fixed = points.slice(0, MAX_POINTS / 2);
    },
    setBeacons(next) {
      beacons = next;
    },
    fire(from, to, color, onLand, options = {}) {
      const path = options.path ? surfacePath(options.path) : undefined;
      const points = path ? path.points : arcPoints(from, to, 96);
      const material = lineMaterial(shared, 0.85);
      // a copy: a flight keeps the colour it was fired in
      (material.uniforms.color.value as Color).copy(colourOf(color));
      const line = linesOf(segments([points.map(toPlace)]), material, shared);
      line.geometry.setDrawRange(0, 2);
      arcs.add(line);
      const duration = still ? 1 : Math.max(1, options.duration ?? params.flight * 1000);
      flights.push({ from, to, color, fired: performance.now(), duration, line, total: points.length, onLand, id: options.id, path, tint: tintOf(color) });
    },
    setNetwork(lines) {
      networkLines.geometry.dispose();
      networkLines.geometry = segments(lines.map((line) => surfacePath(line, 0.02, 1.0025).points.map(toPlace)));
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
    setView(next) {
      view.look(next);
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
      renderer.dispose();
      canvas.remove();
      void theme;
    },
  };
}
