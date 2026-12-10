// The globe in WebGL (three.js): a dark sphere with a graticule mesh and
// country lines, an atmosphere glow, fading report points, monitor beacons,
// and projectiles on great-circle arcs. Everything is drawn from bundled
// geometry; nothing is fetched.

import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  Line,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Points,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  WebGLRenderer,
} from 'three';
import { WORLD_LINES, type LonLat } from '../geo.ts';
import { colours, onColours, type Colours } from '../theme.ts';
import { age, arcPoints, DEFAULT_GLOBE, pulseAt, reducedMotion, surfacePath, toVector, type Beacon, type Globe, type GlobeParams, type GlobePoint, type Projectile, type Ring } from './model.ts';

const POINTS_VERTEX = /* glsl */ `
  attribute float size;
  attribute float alpha;
  attribute vec3 tint;
  varying float vAlpha;
  varying vec3 vTint;
  uniform float pixelRatio;
  void main() {
    vAlpha = alpha;
    vTint = tint;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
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

function v3([x, y, z]: [number, number, number], r = R): Vector3 {
  return new Vector3(x * r, y * r, z * r);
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
  readonly geometry = new BufferGeometry();
  readonly object: Points;
  private positions = new Float32Array(MAX_POINTS * 3);
  private sizes = new Float32Array(MAX_POINTS);
  private alphas = new Float32Array(MAX_POINTS);
  private tints = new Float32Array(MAX_POINTS * 3);

  constructor(fragment: string, pixelRatio: number, additive = false) {
    this.geometry.setAttribute('position', new BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('size', new BufferAttribute(this.sizes, 1));
    this.geometry.setAttribute('alpha', new BufferAttribute(this.alphas, 1));
    this.geometry.setAttribute('tint', new BufferAttribute(this.tints, 3));
    this.geometry.setDrawRange(0, 0);
    const material = new ShaderMaterial({
      vertexShader: POINTS_VERTEX,
      fragmentShader: fragment,
      uniforms: { pixelRatio: { value: pixelRatio } },
      transparent: true,
      depthWrite: false,
      blending: additive ? AdditiveBlending : undefined,
    });
    this.object = new Points(this.geometry, material);
    this.object.frustumCulled = false;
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
  renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;cursor:grab';
  renderer.domElement.dataset.testid = 'globe';
  renderer.domElement.dataset.renderer = 'webgl';
  container.append(renderer.domElement);

  const scene = new Scene();
  const camera = new PerspectiveCamera(32, 1, 0.1, 100);
  let distance = 4.2;
  camera.position.set(0, 0, distance);

  const earth = new Group();
  earth.rotation.x = 0.38;
  scene.add(earth);
  const spin = new Group();
  earth.add(spin);

  const sphereMaterial = new MeshBasicMaterial({ color: 0x000000 });
  spin.add(new Mesh(new SphereGeometry(R * 0.998, 64, 48), sphereMaterial));

  // graticule every 15°
  const mesh: number[] = [];
  for (let lon = -180; lon < 180; lon += 15) for (let lat = -90; lat < 90; lat += 5) mesh.push(...toVector([lon, lat]), ...toVector([lon, lat + 5]));
  for (let lat = -75; lat <= 75; lat += 15) for (let lon = -180; lon < 180; lon += 5) mesh.push(...toVector([lon, lat]), ...toVector([lon + 5, lat]));
  const meshGeometry = new BufferGeometry();
  meshGeometry.setAttribute('position', new BufferAttribute(new Float32Array(mesh.map((x) => x * 1.001)), 3));
  const meshMaterial = new LineBasicMaterial({ transparent: true, opacity: 0.16 });
  const meshLines = new LineSegments(meshGeometry, meshMaterial);
  spin.add(meshLines);

  const borders: number[] = [];
  for (const line of WORLD_LINES) for (let i = 1; i < line.length; i++) borders.push(...toVector(line[i - 1] as LonLat), ...toVector(line[i] as LonLat));
  const bordersGeometry = new BufferGeometry();
  bordersGeometry.setAttribute('position', new BufferAttribute(new Float32Array(borders.map((x) => x * 1.002)), 3));
  const bordersMaterial = new LineBasicMaterial({ transparent: true, opacity: 0.75 });
  const borderLines = new LineSegments(bordersGeometry, bordersMaterial);
  spin.add(borderLines);

  const glowMaterial = new ShaderMaterial({
    vertexShader: GLOW_VERTEX,
    fragmentShader: GLOW_FRAGMENT,
    uniforms: { tint: { value: new Color() }, strength: { value: params.glow } },
    side: BackSide,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
  scene.add(new Mesh(new SphereGeometry(R * 1.18, 64, 48), glowMaterial));

  const dots = new PointLayer(DOT_FRAGMENT, pixelRatio);
  const rings = new PointLayer(RING_FRAGMENT, pixelRatio);
  const beaconLayer = new PointLayer(RING_FRAGMENT, pixelRatio);
  const beaconCores = new PointLayer(DOT_FRAGMENT, pixelRatio);
  spin.add(dots.object, rings.object, beaconLayer.object, beaconCores.object);

  const arcs = new Group();
  spin.add(arcs);

  // the fibre network, faint, under fibre pulses (shown in fibre mode)
  const networkMaterial = new LineBasicMaterial({ transparent: true, opacity: 0.4, depthWrite: false });
  const networkLines = new LineSegments(new BufferGeometry(), networkMaterial);
  networkLines.visible = false;
  spin.add(networkLines);
  const heads = new PointLayer(DOT_FRAGMENT, pixelRatio, true);
  spin.add(heads.object);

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
    sphereMaterial.color.set(mixHex(next.background, next.text, 0.04));
    meshMaterial.color.copy(c.primary);
    networkMaterial.color.copy(c.accent);
    bordersMaterial.color.copy(c.primary);
    (glowMaterial.uniforms.tint.value as Color).copy(c.primary);
  };
  const stopTheme = onColours(paintTheme);

  let fading: GlobePoint[] = [];
  let fixed: GlobePoint[] = [];
  let beacons: Beacon[] = [];
  const flights: (Projectile & { line: Line; positions: Float32Array; total: number })[] = [];
  let landed: Ring[] = [];
  let paused = false;
  let held = false;
  let angle = 0;
  let pickHandler: ((id: string | null) => void) | null = null;
  const colorCache = new Map<string, Color>();
  const colourOf = (value: string) => {
    if (value === 'primary') return c.primary;
    if (value === 'accent') return c.accent;
    if (value === 'warn') return c.warn;
    let color = colorCache.get(value);
    if (!color) colorCache.set(value, (color = new Color(value)));
    return color;
  };

  const resize = () => {
    const { clientWidth: w, clientHeight: h } = container;
    if (w === 0 || h === 0) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // keep the whole globe in a tall or wide frame
    const fit = w < h ? distance * (h / w) * 0.95 : distance;
    camera.position.set(0, 0, Math.max(2.2, fit));
    camera.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(container);

  // drag to turn, wheel to zoom
  let drag: { x: number; y: number; angle: number; tilt: number; moved: boolean } | null = null;
  const canvas = renderer.domElement;
  canvas.addEventListener('pointerdown', (event) => {
    drag = { x: event.clientX, y: event.clientY, angle, tilt: earth.rotation.x, moved: false };
    canvas.setPointerCapture(event.pointerId);
    canvas.style.cursor = 'grabbing';
    held = true;
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!drag) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
    angle = drag.angle + dx * 0.006;
    earth.rotation.x = Math.max(-1.2, Math.min(1.2, drag.tilt + dy * 0.006));
  });
  canvas.addEventListener('pointerup', (event) => {
    const wasDrag = drag?.moved;
    drag = null;
    held = false;
    canvas.style.cursor = 'grab';
    if (!wasDrag) pick(event.clientX, event.clientY);
  });
  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      distance = Math.max(2.2, Math.min(8, distance * (1 + Math.sign(event.deltaY) * 0.08)));
      resize();
    },
    { passive: false },
  );

  function screenOf(at: LonLat): { x: number; y: number; front: boolean } {
    const p = v3(toVector(at)).applyMatrix4(spin.matrixWorld);
    const front = p.clone().normalize().dot(camera.position.clone().normalize()) > 0.05;
    const s = p.project(camera);
    const rect = canvas.getBoundingClientRect();
    return { x: rect.left + ((s.x + 1) / 2) * rect.width, y: rect.top + ((1 - s.y) / 2) * rect.height, front };
  }

  function pick(x: number, y: number): void {
    let best: { id: string; d: number } | null = null;
    for (const b of beacons) {
      const s = screenOf(b.at);
      if (!s.front) continue;
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < 14 && (!best || d < best.d)) best = { id: b.id, d };
    }
    pickHandler?.(best?.id ?? null);
  }

  let last = performance.now();
  let frame = 0;
  const still = reducedMotion();
  function tick(now: number): void {
    frame = requestAnimationFrame(tick);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!paused && !held && !still) angle += (params.rotation * Math.PI) / 180 * dt;
    spin.rotation.y = angle;
    meshLines.visible = params.mesh;
    borderLines.visible = params.borders;
    networkLines.visible = params.animation === 'fibre';
    glowMaterial.uniforms.strength.value = params.glow;

    const life = params.cooldown * 1000;
    fading = fading.filter((p) => age(p.born, now, life) < 1);
    const dotItems = [
      ...fixed.map((p) => ({ at: toVector(p.at).map((x) => x * 1.004) as [number, number, number], size: (p.size ?? params.pointSize) * 1.6, alpha: 0.9, color: colourOf(p.color) })),
      ...fading.map((p) => {
        const a = 1 - age(p.born, now, life);
        return { at: toVector(p.at).map((x) => x * 1.005) as [number, number, number], size: (p.size ?? params.pointSize) * (1.2 + a * 1.4), alpha: 0.15 + 0.85 * a, color: colourOf(p.color) };
      }),
    ];
    dots.write(dotItems);

    landed = landed.filter((r) => now - r.born < 1400);
    const ringItems = [
      ...landed.map((r) => {
        const t = (now - r.born) / 1400;
        return { at: toVector(r.at).map((x) => x * 1.006) as [number, number, number], size: 8 + t * 26, alpha: 1 - t, color: colourOf(r.color) };
      }),
      ...fading
        .filter((p) => now - (p.born ?? 0) < 900)
        .map((p) => {
          const t = (now - (p.born ?? 0)) / 900;
          return { at: toVector(p.at).map((x) => x * 1.006) as [number, number, number], size: 6 + t * 22, alpha: 0.8 * (1 - t), color: c.accent };
        }),
    ];
    rings.write(ringItems);

    beaconLayer.write(beacons.map((b) => ({ at: toVector(b.at).map((x) => x * 1.008) as [number, number, number], size: b.selected ? 26 : 15, alpha: 0.9, color: b.selected ? c.warn : c.accent })));
    beaconCores.write(beacons.map((b) => ({ at: toVector(b.at).map((x) => x * 1.008) as [number, number, number], size: b.selected ? 9 : 6, alpha: 1, color: b.selected ? c.warn : c.accent })));

    const headItems: { at: [number, number, number]; size: number; alpha: number; color: Color }[] = [];
    for (let i = flights.length - 1; i >= 0; i--) {
      const f = flights[i];
      const t = Math.min(1, (now - f.fired) / f.duration);
      if (f.path) {
        // a pulse out along the fibre and back, paced by distance; it lands half way
        const pulse = pulseAt(f.path, t);
        f.line.geometry.setDrawRange(0, Math.max(2, pulse.lit));
        (f.line.material as LineBasicMaterial).opacity = t < 1 ? 0.9 : Math.max(0, 0.9 - (now - f.fired - f.duration) / 1500);
        if (t < 1) headItems.push({ at: pulse.head, size: params.pointSize * 2.6, alpha: 1, color: colourOf(f.color) });
      } else {
        const shown = Math.max(2, Math.ceil(t * f.total));
        f.line.geometry.setDrawRange(0, shown);
        (f.line.material as LineBasicMaterial).opacity = t < 1 ? 0.85 : Math.max(0, 0.85 - (now - f.fired - f.duration) / 2500);
      }
      if ((f.path ? t >= 0.5 : t >= 1) && !f.landed) {
        f.landed = true;
        landed.push({ at: f.to, color: f.color, born: now });
        fading.push({ id: `land-${now}-${i}`, at: f.to, color: f.color, born: now });
        f.onLand?.();
      }
      if ((f.line.material as LineBasicMaterial).opacity <= 0) {
        arcs.remove(f.line);
        f.line.geometry.dispose();
        (f.line.material as LineBasicMaterial).dispose();
        flights.splice(i, 1);
      }
    }
    heads.write(headItems);
    renderer.render(scene, camera);
  }
  resize();
  frame = requestAnimationFrame(tick);

  return {
    kind: 'webgl',
    setParams(next) {
      params = { ...params, ...next };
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
      const points = path ? path.points : arcPoints(from, to);
      const positions = new Float32Array(points.flat());
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(positions, 3));
      geometry.setDrawRange(0, 2);
      const line = new Line(geometry, new LineBasicMaterial({ color: colourOf(color), transparent: true, opacity: 0.85 }));
      arcs.add(line);
      const duration = still ? 1 : Math.max(1, options.duration ?? params.flight * 1000);
      flights.push({ from, to, color, fired: performance.now(), duration, line, positions, total: points.length, onLand, path });
    },
    setNetwork(lines) {
      const segments: number[] = [];
      for (const line of lines) {
        const { points } = surfacePath(line, 0.02, 1.0025);
        for (let i = 1; i < points.length; i++) segments.push(...points[i - 1], ...points[i]);
      }
      networkLines.geometry.dispose();
      networkLines.geometry = new BufferGeometry();
      networkLines.geometry.setAttribute('position', new BufferAttribute(new Float32Array(segments), 3));
    },
    onPick(handler) {
      pickHandler = handler;
    },
    focus([lon, lat]) {
      angle = (-lon * Math.PI) / 180;
      earth.rotation.x = Math.max(-1.2, Math.min(1.2, (lat * Math.PI) / 180));
    },
    setPaused(next) {
      paused = next;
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
