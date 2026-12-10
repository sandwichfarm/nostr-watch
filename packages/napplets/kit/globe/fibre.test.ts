import { describe, expect, it } from 'vitest';
import { angularDistance, type LonLat } from '../geo.ts';
import { FIBRE_BRANCHES, FIBRE_EDGES, FIBRE_NODES, FIBRE_ROUTES, fibreEdges, fibreRoute, shortestPath, type FibreNode } from './fibre.ts';
import { pulseAt, surfacePath } from './model.ts';

const LONDON: LonLat = [-0.12, 51.5];
const NEW_YORK: LonLat = [-73.9, 40.7];
const TOKYO: LonLat = [139.7, 35.7];
const SYDNEY: LonLat = [151.2, -33.9];
const LOS_ANGELES: LonLat = [-118.2, 34.0];
const SAO_PAULO: LonLat = [-46.6, -23.5];
const JOHANNESBURG: LonLat = [28.0, -26.2];

describe('fibre network', () => {
  it('is one connected graph: every node reaches London', () => {
    const nodes = [...Object.keys(FIBRE_NODES), ...Object.keys(FIBRE_BRANCHES)] as FibreNode[];
    for (const node of nodes) expect(shortestPath('lon', node), node).not.toBeNull();
  });
  it('uses every city and branching unit in some route', () => {
    const used = new Set(FIBRE_EDGES.flatMap((e) => [e.a, e.b]));
    for (const node of [...Object.keys(FIBRE_NODES), ...Object.keys(FIBRE_BRANCHES)]) expect(used.has(node as FibreNode), node).toBe(true);
  });
  it('splits routes at their nodes and refuses one that ends at sea', () => {
    expect(FIBRE_EDGES.length).toBeGreaterThan(FIBRE_ROUTES.length);
    expect(() => fibreEdges([{ name: 'x', kind: 'sea', via: ['lon', [0, 0]] }])).toThrow(/starts and ends at a node/);
  });
  it('crosses the Atlantic on a submarine cable from New York to London', () => {
    const r = fibreRoute(NEW_YORK, LONDON);
    expect(r.line[0]).toEqual(NEW_YORK);
    expect(r.line[r.line.length - 1]).toEqual(LONDON);
    expect(r.routes.some((name) => ['Grace Hopper', 'AEConnect', 'Hibernia Express'].includes(name))).toBe(true);
    // longer than the great circle, but not absurdly
    const direct = angularDistance(NEW_YORK, LONDON);
    expect(r.length).toBeGreaterThan(direct);
    expect(r.length).toBeLessThan(direct * 1.4);
  });
  it('crosses the Pacific (and the antimeridian) from Los Angeles to Sydney', () => {
    const r = fibreRoute(LOS_ANGELES, SYDNEY);
    expect(r.length).toBeLessThan(angularDistance(LOS_ANGELES, SYDNEY) * 1.3);
    expect(r.line.some(([lon]) => lon < -150)).toBe(true);
  });
  it('reaches South America and Africa over the sea, not over the poles', () => {
    for (const [a, b] of [[NEW_YORK, SAO_PAULO], [LONDON, JOHANNESBURG], [TOKYO, LONDON]] as [LonLat, LonLat][]) {
      const r = fibreRoute(a, b);
      expect(r.routes.length).toBeGreaterThan(0);
      expect(r.line.every(([, lat]) => Math.abs(lat) < 66)).toBe(true);
    }
  });
  it('keeps two ends near the same city on a stub', () => {
    const r = fibreRoute([-0.2, 51.4], [0.1, 51.6]);
    expect(r.routes).toEqual([]);
    expect(r.line.length).toBe(3);
  });
});

describe('pulse along a surface path', () => {
  const path = surfacePath([[0, 0], [10, 0], [90, 0]]);
  const total = path.along[path.along.length - 1];
  it('samples evenly and knows the length', () => {
    expect(total).toBeCloseTo(Math.PI / 2, 5);
    for (let i = 1; i < path.along.length; i++) expect(path.along[i] - path.along[i - 1]).toBeLessThanOrEqual(0.0101);
  });
  it('is paced by distance: out at the half, home at the end', () => {
    const at = (t: number) => pulseAt(path, t).head;
    const lon = (p: [number, number, number]) => (Math.atan2(p[0], p[2]) * 180) / Math.PI;
    expect(lon(at(0))).toBeCloseTo(0, 3);
    expect(lon(at(0.25))).toBeCloseTo(45, 1);
    expect(lon(at(0.5))).toBeCloseTo(90, 1);
    expect(lon(at(0.75))).toBeCloseTo(45, 1);
    expect(lon(at(1))).toBeCloseTo(0, 3);
    expect(pulseAt(path, 0.75).back).toBe(true);
    expect(pulseAt(path, 0.75).lit).toBe(path.points.length);
  });
});
