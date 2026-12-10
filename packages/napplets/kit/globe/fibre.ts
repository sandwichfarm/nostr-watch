// The long-haul fibre a ping rides: the major intercontinental submarine
// systems and the terrestrial backbone corridors the Tier 1 carriers run
// between the cities they land in. It is a small hand-drawn graph, bundled
// (a napplet fetches nothing): nodes are landing and hub cities (a node may
// stand for nearby landing stations, e.g. `bude` for Bude and Brean), and
// routes pass through them, with sea waypoints that keep a cable offshore.
// Paths are approximate: no cable geometry is traced from a licensed map.
//
// Landing points are from each system's Wikipedia article: MAREA, Dunant,
// Grace Hopper, AEConnect, Havfrue, EXA (Hibernia) Express, EllaLink, SACS,
// Monet, SAm-1, ARCOS-1, Curie, FASTER, Unity, PLCN, Trans-Pacific Express,
// AAG, Southern Cross, Hawaiki, Australia-Japan Cable, APG, Indigo,
// SEA-ME-WE 5 and 6, AAE-1, PEACE, SEACOM, 2Africa, WACS and Equiano.
// Unsourced, drawn from general knowledge: JUPITER, Medusa (through
// Gibraltar), Korea–Russia, and every terrestrial corridor (`kind: 'land'`),
// which runs city to city between the hubs the carriers interconnect at.
//
// `fibreRoute(from, to)` snaps each end to its nearest city, takes the
// shortest path over the graph, and returns the polyline with the two ends
// attached by a short backhaul stub.

import { angularDistance, type LonLat } from '../geo.ts';

export const FIBRE_NODES = {
  // North America
  nyc: [-74.0, 40.71], nj: [-74.05, 40.15], wdc: [-77.04, 38.9], vab: [-75.98, 36.85], atl: [-84.39, 33.75], mia: [-80.19, 25.76], boca: [-80.1, 26.36],
  chi: [-87.63, 41.88], dal: [-96.8, 32.78], den: [-104.99, 39.74], sea: [-122.33, 47.61], ore: [-123.95, 45.3], sfo: [-122.42, 37.77], morro: [-120.85, 35.37],
  lax: [-118.4, 33.9], tor: [-79.38, 43.65], mtl: [-73.57, 45.5], hfx: [-63.57, 44.65], van: [-123.12, 49.28], mex: [-99.13, 19.43], hnl: [-158.1, 21.35],
  // Latin America
  pan: [-79.52, 8.98], lim: [-77.04, -12.05], vap: [-71.62, -33.05], scl: [-70.67, -33.45], bue: [-58.38, -34.6], sao: [-46.63, -23.55], santos: [-46.33, -23.96],
  rio: [-43.2, -22.9], for: [-38.54, -3.73],
  // Europe
  lon: [-0.13, 51.5], bude: [-4.55, 50.83], dub: [-6.26, 53.35], killala: [-9.22, 54.21], ams: [4.9, 52.37], fra: [8.68, 50.11], par: [2.35, 48.86],
  sthil: [-1.95, 46.72], bio: [-2.93, 43.26], mad: [-3.7, 40.42], bcn: [2.17, 41.39], mrs: [5.37, 43.3], goa: [8.93, 44.41], mil: [9.19, 45.46],
  lis: [-9.14, 38.72], blaa: [8.13, 55.73], ham: [10.0, 53.55], cph: [12.57, 55.68], sto: [18.07, 59.33], krs: [8.0, 58.15], vie: [16.37, 48.21],
  waw: [21.01, 52.23], mow: [37.62, 55.75], hel: [24.94, 60.17], led: [30.3, 59.94], cat: [15.09, 37.5], bari: [16.87, 41.12], crete: [24.77, 35.07],
  ist: [28.98, 41.01], marm: [28.27, 36.85], sof: [23.32, 42.7],
  // Middle East, South Asia
  psd: [32.3, 31.26], cai: [31.24, 30.04], zaf: [32.65, 29.11], yanbu: [38.06, 24.09], jed: [39.17, 21.54], dji: [43.15, 11.59], mct: [58.4, 23.6],
  fuj: [56.33, 25.12], dxb: [55.27, 25.2], khi: [67.0, 24.86], bom: [72.88, 19.08], del: [77.21, 28.61], maa: [80.27, 13.08], cmb: [79.86, 6.93],
  // Africa
  mba: [39.67, -4.04], nbo: [36.82, -1.29], dar: [39.28, -6.79], mpm: [32.57, -25.97], dur: [31.02, -29.86], cpt: [18.42, -33.92], jnb: [28.05, -26.2],
  swk: [14.53, -22.68], lad: [13.23, -8.84], pnr: [11.86, -4.78], los: [3.38, 6.52], lfw: [1.22, 6.13], acc: [-0.19, 5.6], abj: [-4.01, 5.36],
  dkr: [-17.45, 14.69], rai: [-23.51, 14.93], lpa: [-15.42, 27.99], mgq: [45.34, 2.05],
  // Asia
  sin: [103.82, 1.35], cgk: [106.85, -6.2], hkg: [114.17, 22.32], can: [113.26, 23.13], sha: [121.47, 31.23], pek: [116.4, 39.9], tao: [120.38, 36.07],
  tyo: [139.69, 35.69], osa: [135.5, 34.69], pus: [129.08, 35.18], sel: [126.98, 37.57], tpe: [121.56, 25.03], mnl: [120.98, 14.6], sgn: [107.08, 10.35],
  bkk: [100.5, 13.75], vvo: [131.89, 43.12], khv: [135.07, 48.48], ikt: [104.28, 52.29], ovb: [82.93, 55.03], svx: [60.6, 56.84], uln: [106.92, 47.92],
  gum: [144.8, 13.47],
  // Oceania
  syd: [151.21, -33.87], mel: [144.96, -37.81], adl: [138.6, -34.93], per: [115.86, -31.95], akl: [174.76, -36.85], suv: [178.44, -18.14],
} satisfies Record<string, LonLat>;

/** Branching units at sea: where a branch leaves a trunk. Routes pass through them; a ping never starts at one. */
export const FIBRE_BRANCHES = {
  bu_havfrue: [3.5, 57.4], bu_curie: [-88.0, -2.0], bu_jupiter: [145.0, 31.0], bu_aden: [51.8, 12.2], bu_ionian: [20.0, 36.5],
} satisfies Record<string, LonLat>;

export type FibreCity = keyof typeof FIBRE_NODES;
export type FibreNode = FibreCity | keyof typeof FIBRE_BRANCHES;

export interface FibreRoute {
  name: string;
  /** sea: a submarine system; land: a terrestrial backbone corridor. */
  kind: 'sea' | 'land';
  /** Cities it joins, in order, with [lon, lat] waypoints between them that keep it at sea. */
  via: (FibreNode | LonLat)[];
}

/** Waypoints shared by many systems. */
const W = {
  scotland: [-4.5, 59.3], fairisle: [-1.6, 59.5], gibraltar: [-5.6, 35.95], alboran: [-2.0, 36.4], galicia: [-10.5, 43.5], brittany: [-7.0, 48.3], biscay: [-9.5, 45.5],
  sicily: [11.8, 37.0], sardinia: [8.3, 38.6], otranto: [18.8, 40.2], levant: [27.0, 34.0],
  redsea_n: [34.3, 27.3], redsea_s: [40.5, 17.0], bab: [43.4, 12.6], arabian: [62.0, 15.0], somalia: [49.5, 3.0],
  lakshad: [74.5, 8.0], ceylon_e: [82.0, 9.0], andaman: [94.5, 6.3], malacca_n: [98.5, 5.3], malacca_s: [101.0, 2.6],
  wa: [109.0, -15.0], bight: [126.0, -36.5], bass: [143.0, -40.0], tasman: [150.5, -38.0],
  scs: [111.5, 13.0], gulf_thai: [102.5, 8.0], tioman: [104.5, 3.0], luzon: [120.0, 20.5], kyushu: [133.0, 31.0], izu: [141.5, 33.0],
  png: [154.0, -2.0], coral: [156.5, -14.0], mozch: [41.0, -16.0], agulhas: [20.0, -35.2], benguela: [12.5, -18.0], guinea: [7.0, 1.5],
  liberia: [-9.5, 4.0], sierra: [-15.0, 8.5], nova: [-64.0, 41.5], nwatl: [-45.0, 46.0], florida: [-79.5, 24.5], yucatan: [-85.5, 21.5],
  carib: [-80.0, 13.0], bahamas: [-72.0, 23.0], antilles: [-55.0, 12.0], recife: [-34.4, -7.5], bahia: [-37.0, -14.5], abrolhos: [-39.0, -20.0],
  uruguay: [-50.0, -32.0], plata: [-55.0, -35.5], peru: [-79.5, -6.0], atacama: [-73.5, -24.0], mexico_w: [-110.0, 18.0],
} satisfies Record<string, LonLat>;

export const FIBRE_ROUTES: FibreRoute[] = [
  // Atlantic
  { name: 'MAREA', kind: 'sea', via: ['vab', W.biscay, 'bio'] },
  { name: 'Dunant', kind: 'sea', via: ['vab', [-9.5, 47], 'sthil'] },
  { name: 'Grace Hopper', kind: 'sea', via: ['nyc', W.nova, W.nwatl, [-12, 49.8], 'bude', W.brittany, W.biscay, 'bio'] },
  { name: 'AEConnect', kind: 'sea', via: ['nyc', W.nova, W.nwatl, [-12.5, 54.5], 'killala'] },
  { name: 'Havfrue', kind: 'sea', via: ['nj', W.nova, [-35, 52], [-11, 56], [-9, 58.8], W.scotland, W.fairisle, 'bu_havfrue', 'blaa'] },
  { name: 'Havfrue (Kristiansand)', kind: 'sea', via: ['bu_havfrue', 'krs'] },
  { name: 'EXA Express', kind: 'sea', via: ['hfx', [-40, 48], [-12, 50.5], 'bude'] },
  { name: 'EllaLink', kind: 'sea', via: ['lis', [-17, 32.6], 'rai', 'for'] },
  { name: 'SACS', kind: 'sea', via: ['lad', 'for'] },
  { name: 'Monet', kind: 'sea', via: ['boca', W.bahamas, W.antilles, 'for', W.recife, W.bahia, W.abrolhos, 'rio', 'santos'] },
  { name: 'SAm-1', kind: 'sea', via: ['santos', W.uruguay, W.plata, 'bue'] },
  { name: 'ARCOS-1', kind: 'sea', via: ['mia', W.florida, W.yucatan, W.carib, 'pan'] },
  // Pacific, Americas
  { name: 'Curie', kind: 'sea', via: ['lax', W.mexico_w, 'bu_curie', W.atacama, 'vap'] },
  { name: 'Curie (Panama)', kind: 'sea', via: ['bu_curie', 'pan'] },
  { name: 'SAm-1', kind: 'sea', via: ['pan', W.peru, 'lim', W.atacama, 'vap'] },
  // Pacific
  { name: 'FASTER', kind: 'sea', via: ['ore', [-150, 45], [170, 40], 'tyo', W.izu, W.kyushu, W.luzon, 'tpe'] },
  { name: 'Unity', kind: 'sea', via: ['lax', [-160, 36], [160, 36], 'tyo'] },
  { name: 'JUPITER', kind: 'sea', via: ['lax', [-160, 33], [165, 33], 'bu_jupiter', 'osa'] },
  { name: 'JUPITER (Philippines)', kind: 'sea', via: ['bu_jupiter', [130, 18], 'mnl'] },
  { name: 'PLCN', kind: 'sea', via: ['lax', [-160, 28], [150, 24], W.luzon, 'tpe'] },
  { name: 'Trans-Pacific Express', kind: 'sea', via: ['ore', [-150, 42], [165, 36], W.izu, [131, 29], 'sha'] },
  { name: 'Trans-Pacific Express (Korea)', kind: 'sea', via: ['sha', 'pus'] },
  { name: 'AAG', kind: 'sea', via: ['lax', 'hnl', 'gum', 'mnl', [119, 19.5], 'hkg', W.scs, [109.6, 10.5], 'sgn', W.tioman, 'sin'] },
  { name: 'Southern Cross', kind: 'sea', via: ['morro', 'hnl', 'suv', 'syd'] },
  { name: 'Southern Cross (north)', kind: 'sea', via: ['ore', 'hnl'] },
  { name: 'Southern Cross (New Zealand)', kind: 'sea', via: ['suv', 'akl'] },
  { name: 'Hawaiki', kind: 'sea', via: ['ore', 'hnl', [-170, -10], 'akl', 'syd'] },
  { name: 'Australia-Japan Cable', kind: 'sea', via: ['tyo', 'gum', W.png, W.coral, [155, -28], 'syd'] },
  // Intra-Asia (APG, SJC)
  { name: 'APG', kind: 'sea', via: ['tyo', W.izu, W.kyushu, 'sha', 'tpe', 'hkg'] },
    { name: 'APG (Thailand)', kind: 'sea', via: ['bkk', W.gulf_thai, W.tioman, 'sin'] },
  { name: 'Indigo West', kind: 'sea', via: ['sin', [105.3, -2.3], 'cgk', [106.2, -5.7], [105.6, -6.1], [104.5, -7.5], W.wa, 'per'] },
  { name: 'Indigo Central', kind: 'sea', via: ['per', [114, -35.5], W.bight, W.bass, W.tasman, 'syd'] },
  // Europe – Asia, Africa (SEA-ME-WE 5/6, AAE-1, PEACE, SEACOM, 2Africa)
  { name: 'SEA-ME-WE (Malacca)', kind: 'sea', via: ['sin', W.malacca_s, W.malacca_n, W.andaman, 'cmb'] },
  { name: 'SEA-ME-WE (India)', kind: 'sea', via: ['cmb', W.ceylon_e, 'maa'] },
  { name: 'SEA-ME-WE (Mumbai)', kind: 'sea', via: ['cmb', W.lakshad, 'bom'] },
  { name: 'SEA-ME-WE (Arabian Sea)', kind: 'sea', via: ['bom', W.arabian, 'bu_aden', 'dji'] },
  { name: 'SEA-ME-WE (Pakistan)', kind: 'sea', via: ['khi', [62, 20], 'bu_aden'] },
  { name: 'AAE-1 (Gulf)', kind: 'sea', via: ['khi', [61, 24], 'mct', 'fuj'] },
  { name: 'SEA-ME-WE (Oman)', kind: 'sea', via: ['mct', [60.2, 22.7], [58.8, 18.5], 'bu_aden'] },
  { name: 'SEA-ME-WE (Red Sea)', kind: 'sea', via: ['dji', W.bab, W.redsea_s, 'jed', 'yanbu', W.redsea_n, 'zaf'] },
  { name: 'SEA-ME-WE (Mediterranean)', kind: 'sea', via: ['psd', W.levant, 'crete', 'bu_ionian', 'cat', [15.3, 36.45], W.sicily, W.sardinia, [6.5, 41.5], 'mrs'] },
  { name: 'AAE-1 (Italy)', kind: 'sea', via: ['bu_ionian', W.otranto, [17.8, 41.0], 'bari'] },
  { name: 'SEA-ME-WE 5 (Turkey)', kind: 'sea', via: ['crete', 'marm'] },
  { name: '2Africa (Genoa)', kind: 'sea', via: ['mrs', 'goa'] },
  { name: '2Africa (Barcelona)', kind: 'sea', via: ['mrs', 'bcn'] },
  { name: 'Medusa', kind: 'sea', via: ['bcn', W.alboran, W.gibraltar, [-9.6, 36.8], 'lis'] },
  { name: 'PEACE', kind: 'sea', via: ['bu_aden', [52.6, 10.0], W.somalia, 'mgq', 'mba'] },
  { name: 'SEACOM', kind: 'sea', via: ['bom', [58, 2], 'mba'] },
  // Africa around the coast (2Africa, WACS, Equiano, EASSy)
  { name: '2Africa (east)', kind: 'sea', via: ['mba', 'dar', W.mozch, [36, -24.5], 'mpm', 'dur', [27, -34.5], W.agulhas, 'cpt'] },
  { name: 'WACS', kind: 'sea', via: ['cpt', [15.5, -30], 'swk', W.benguela, 'lad', 'pnr', W.guinea, 'los', 'lfw', 'acc', 'abj', W.liberia, W.sierra, [-20, 11], 'rai', 'lpa', [-11, 34], 'lis'] },
  { name: '2Africa (west)', kind: 'sea', via: ['lpa', [-18.5, 21], 'dkr', [-17.8, 11], W.sierra, W.liberia, 'abj'] },
  { name: 'Equiano', kind: 'sea', via: ['lis', [-14, 30], [-20, 16], [-12, 3], [-1, 4.5], 'lfw', 'los', [4, 0], [-5.7, -15.9], 'swk', [15.5, -30], 'cpt'] },
  { name: 'WACS (UK)', kind: 'sea', via: ['lis', W.galicia, W.brittany, 'bude'] },
  // North America backbone
  { name: 'US east coast', kind: 'land', via: ['mtl', 'nyc', 'nj', 'wdc', 'vab'] },
  { name: 'US south-east', kind: 'land', via: ['wdc', 'atl', 'mia', 'boca'] },
  { name: 'US southern', kind: 'land', via: ['atl', 'dal', 'lax'] },
  { name: 'US northern', kind: 'land', via: ['nyc', 'chi', 'den', 'sfo'] },
  { name: 'US north-west', kind: 'land', via: ['chi', 'sea', 'van'] },
  { name: 'US west coast', kind: 'land', via: ['sea', 'ore', 'sfo', 'morro', 'lax'] },
  { name: 'Canada', kind: 'land', via: ['chi', 'tor', 'mtl', 'hfx'] },
  { name: 'Mexico', kind: 'land', via: ['dal', 'mex', 'pan'] },
  // Latin America backbone
  { name: 'Brazil', kind: 'land', via: ['santos', 'sao', 'rio'] },
  { name: 'Southern Cone', kind: 'land', via: ['sao', 'bue', 'scl', 'vap'] },
  // Europe backbone
  { name: 'UK, Ireland', kind: 'land', via: ['killala', 'dub', 'lon', 'bude'] },
  { name: 'FLAP west', kind: 'land', via: ['lon', 'ams', 'fra'] },
  { name: 'FLAP south', kind: 'land', via: ['lon', 'par', 'fra'] },
  { name: 'France', kind: 'land', via: ['sthil', 'par', 'mrs'] },
  { name: 'Iberia', kind: 'land', via: ['lis', 'mad', 'bio', 'par'] },
  { name: 'Iberia (Barcelona)', kind: 'land', via: ['mad', 'bcn', 'mrs'] },
  { name: 'Alps', kind: 'land', via: ['fra', 'mil', 'goa'] },
  { name: 'Italy', kind: 'land', via: ['mil', 'bari', 'cat'] },
  { name: 'Nordics', kind: 'land', via: ['ams', 'ham', 'cph', 'sto', 'hel', 'led', 'mow'] },
  { name: 'Denmark, Norway', kind: 'land', via: ['blaa', 'ham'] },
  { name: 'Norway, Sweden', kind: 'land', via: ['krs', 'sto'] },
  { name: 'Central Europe', kind: 'land', via: ['fra', 'waw', 'mow'] },
  { name: 'Balkans', kind: 'land', via: ['fra', 'vie', 'sof', 'ist', 'marm'] },
  // Asia backbone
  { name: 'Trans-Siberian', kind: 'land', via: ['mow', 'svx', 'ovb', 'ikt', 'khv', 'vvo'] },
  { name: 'Trans-Mongolian', kind: 'land', via: ['ikt', 'uln', 'pek'] },
  { name: 'China', kind: 'land', via: ['pek', 'tao', 'sha', 'can', 'hkg'] },
  { name: 'China (Beijing)', kind: 'land', via: ['pek', 'sha'] },
  { name: 'Korea', kind: 'land', via: ['sel', 'pus'] },
  { name: 'Korea, Russia', kind: 'sea', via: ['pus', 'vvo'] },
  { name: 'Japan', kind: 'land', via: ['tyo', 'osa'] },
  { name: 'India', kind: 'land', via: ['bom', 'del', 'maa', 'bom'] },
  { name: 'India, Pakistan', kind: 'land', via: ['khi', 'del'] },
  { name: 'Gulf', kind: 'land', via: ['fuj', 'dxb', 'mct'] },
  { name: 'Egypt', kind: 'land', via: ['psd', 'cai', 'zaf'] },
  { name: 'Malay Peninsula', kind: 'land', via: ['bkk', [100.4, 6.9], [101.7, 3.1], 'sin'] },
  // Africa, Oceania backbone
  { name: 'Kenya', kind: 'land', via: ['mba', 'nbo'] },
  { name: 'South Africa', kind: 'land', via: ['cpt', 'jnb', 'dur'] },
  { name: 'Australia', kind: 'land', via: ['per', 'adl', 'mel', 'syd'] },
];

/** One edge between two nodes: its polyline (both ends included) and its length in radians. */
export interface FibreEdge {
  a: FibreNode;
  b: FibreNode;
  route: string;
  kind: 'sea' | 'land';
  line: LonLat[];
  length: number;
}

function lengthOf(line: LonLat[]): number {
  let total = 0;
  for (let i = 1; i < line.length; i++) total += angularDistance(line[i - 1], line[i]);
  return total;
}

const isNode = (step: FibreNode | LonLat): step is FibreNode => typeof step === 'string';
const where = (node: FibreNode): LonLat => ((FIBRE_NODES as Record<string, LonLat>)[node] ?? (FIBRE_BRANCHES as Record<string, LonLat>)[node]) as LonLat;

/** Split every route into node-to-node edges. A route must start and end at a node. */
export function fibreEdges(routes: FibreRoute[] = FIBRE_ROUTES): FibreEdge[] {
  const edges: FibreEdge[] = [];
  for (const route of routes) {
    const [first, ...rest] = route.via;
    if (!isNode(first) || !isNode(route.via[route.via.length - 1])) throw new Error(`${route.name}: a route starts and ends at a node`);
    let from = first;
    let line: LonLat[] = [where(first)];
    for (const step of rest) {
      if (!isNode(step)) {
        line.push(step);
        continue;
      }
      line.push(where(step));
      edges.push({ a: from, b: step, route: route.name, kind: route.kind, line, length: lengthOf(line) });
      from = step;
      line = [where(step)];
    }
  }
  return edges;
}

function sameAt(a: LonLat, b: LonLat): boolean {
  return Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;
}

export const FIBRE_EDGES = fibreEdges();

function nearestNode(at: LonLat): FibreCity {
  let best: FibreCity = 'lon';
  let d = Infinity;
  for (const [id, place] of Object.entries(FIBRE_NODES) as [FibreCity, LonLat][]) {
    const x = angularDistance(at, place);
    if (x < d) [best, d] = [id, x];
  }
  return best;
}

/** Shortest path (Dijkstra over edge length) from city `a` to city `b`, as the edges in travel order; null when apart. */
export function shortestPath(a: FibreNode, b: FibreNode, edges: FibreEdge[] = FIBRE_EDGES): { edge: FibreEdge; forward: boolean }[] | null {
  if (a === b) return [];
  const adjacent = new Map<FibreNode, { edge: FibreEdge; to: FibreNode; forward: boolean }[]>();
  for (const edge of edges) {
    adjacent.set(edge.a, [...(adjacent.get(edge.a) ?? []), { edge, to: edge.b, forward: true }]);
    adjacent.set(edge.b, [...(adjacent.get(edge.b) ?? []), { edge, to: edge.a, forward: false }]);
  }
  const dist = new Map<FibreNode, number>([[a, 0]]);
  const prev = new Map<FibreNode, { from: FibreNode; edge: FibreEdge; forward: boolean }>();
  const done = new Set<FibreNode>();
  for (;;) {
    let here: FibreNode | null = null;
    for (const [node, d] of dist) if (!done.has(node) && (here === null || d < dist.get(here)!)) here = node;
    if (here === null) return null;
    if (here === b) break;
    done.add(here);
    for (const { edge, to, forward } of adjacent.get(here) ?? []) {
      const d = dist.get(here)! + edge.length;
      if (d < (dist.get(to) ?? Infinity)) {
        dist.set(to, d);
        prev.set(to, { from: here, edge, forward });
      }
    }
  }
  const out: { edge: FibreEdge; forward: boolean }[] = [];
  for (let at = b; at !== a; ) {
    const step = prev.get(at)!;
    out.unshift({ edge: step.edge, forward: step.forward });
    at = step.from;
  }
  return out;
}

export interface Fibre {
  /** The polyline the ping rides, `from` first and `to` last. */
  line: LonLat[];
  /** Great-circle length of `line` in radians. */
  length: number;
  /** Cable and corridor names along the way, in order, without repeats. */
  routes: string[];
}

/** The fibre path from `from` to `to`: a stub to the nearest city, the shortest path over the network, a stub out. */
export function fibreRoute(from: LonLat, to: LonLat): Fibre {
  const a = nearestNode(from);
  const b = nearestNode(to);
  const path = shortestPath(a, b);
  if (!path) return { line: [from, to], length: angularDistance(from, to), routes: [] };
  const line: LonLat[] = [from];
  const routes: string[] = [];
  const push = (p: LonLat) => {
    if (!sameAt(line[line.length - 1], p)) line.push(p);
  };
  push(where(a));
  for (const { edge, forward } of path) {
    for (const p of forward ? edge.line : [...edge.line].reverse()) push(p);
    if (routes[routes.length - 1] !== edge.route) routes.push(edge.route);
  }
  push(to);
  return { line, length: lengthOf(line), routes };
}
