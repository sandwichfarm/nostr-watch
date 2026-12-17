// Monitor globe: monitors that publish a geohash are beacons. The selected
// monitor's 30166 reports leave it on great-circle arcs and land where that
// monitor places each relay. A side list shows the reports and links to `relay`.
// Only active monitors (kit/activity.ts) are beacons or the default; one opened
// by intent is shown anyway. Monitors show their profile name (kit/identity.ts).
// Two animations: `projectile` (the default) flies each report on an arc in the
// flight time; `fibre` sends it as a ping along the long-haul fibre network
// (kit/globe/fibre.ts), out to the relay and back in its measured open RTT.

import { boot } from '../kit/app.ts';
import { loadMonitors, loadObservations, NoOutbox, subscribeReports } from '../kit/data.ts';
import { loadActivity, referenceTime } from '../kit/activity.ts';
import { h } from '../kit/dom.ts';
import { displayName, npubOf, who } from '../kit/identity.ts';
import { indexerEditor, startIndexers } from '../kit/indexers.ts';
import { decodeGeohash, type LonLat } from '../kit/geo.ts';
import { createGlobe, GLOBE_PARAMS, type GlobeParams } from '../kit/globe/index.ts';
import { FIBRE_EDGES, fibreRoute } from '../kit/globe/fibre.ts';
import { bindParams } from '../kit/globe/params.ts';
import { link, onOpen } from '../kit/links.ts';
import { shortUrl, type Monitor, type Observation } from '../kit/nip66.ts';
import { loadPrefs, savePrefs } from '../kit/prefs.ts';
import { spacer } from '../kit/toolbar.ts';
import { pickDefault, pingMs, placed, reportsBy } from './src/model.ts';
import './styles.css';

const SELECTION = 'monitor-globe:selection';
const PARAMS = 'monitor-globe:params';

const app = await boot();
app.root.classList.add('mg');

// toolbar: pause, the selected monitor, a hint, the controls
const pause = h('button', { class: 'btn pri', type: 'button', 'data-testid': 'pause', 'aria-pressed': 'false', title: 'Pause', 'aria-label': 'Pause' }, '❚❚');
const chosen = h('span', { class: 'chip', 'data-testid': 'selected' }, '…');
const hint = h('span', { class: 'count hide-compact', 'data-testid': 'hint' });
const gear = h('button', { class: 'btn', type: 'button', 'data-testid': 'gear', 'aria-expanded': 'false', title: 'Globe controls', 'aria-label': 'Globe controls' }, '⚙');
app.toolbar.append(pause, chosen, spacer(), hint, gear);

// body: the globe and, beside it, the reports
const stage = h('div', { class: 'globe-stage', 'data-testid': 'stage' });
const listHead = h('div', { class: 'side-head' }, h('span', { 'data-testid': 'reports-count' }, 'reports'), h('span', { class: 'r' }, 'open'), h('span', { class: 'r' }, 'cc'));
const list = h('div', { class: 'side-rows', 'data-testid': 'reports' });
const side = h('aside', { class: 'side hide-compact', 'aria-label': 'Reports' }, listHead, list);
const wrap = h('div', { class: 'mg-wrap' }, h('div', { class: 'mg-globe' }, stage), side);
app.body.prepend(wrap);

const globe = createGlobe(stage);
// one NAP-CONFIG schema: the globe controls and the indexer relays
const indexers = await startIndexers({ config: false });
const applyParams = (values: Partial<GlobeParams>) => {
  globe.setParams(values);
  stage.dataset.animation = values.animation ?? 'projectile';
};
const bound = await bindParams(PARAMS, GLOBE_PARAMS, (values) => applyParams(values as Partial<GlobeParams>), indexers.config);
applyParams(bound.values as Partial<GlobeParams>);
globe.setNetwork(FIBRE_EDGES.map((edge) => edge.line));
const panel = h('div', { class: 'overlay mg-panel', hidden: true }, bound.panel, indexerEditor(indexers));
stage.parentElement!.append(panel);
gear.addEventListener('click', () => {
  panel.hidden = !panel.hidden;
  gear.setAttribute('aria-expanded', String(!panel.hidden));
});

let paused = false;
const showPaused = () => {
  pause.textContent = paused ? '▶' : '❚❚';
  pause.setAttribute('aria-pressed', String(paused));
  pause.title = paused ? 'Resume' : 'Pause';
  pause.setAttribute('aria-label', pause.title);
  globe.setPaused(paused);
};
pause.addEventListener('click', () => {
  paused = !paused;
  showPaused();
  if (!paused) volley();
});
showPaused();

let monitors: Monitor[] = [];
/** Active monitors with a place: the beacons. */
let geo = new Map<string, LonLat>();
/** Every monitor with a place (an intent may open an inactive one). */
let geoAll = new Map<string, LonLat>();
let reports = new Map<string, Observation[]>();
let selected = '';
let rows = new Map<string, HTMLElement>();
let queue: Observation[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
let stopLive: (() => void) | undefined;

function flightMs(): number {
  return Number(bound.values.flight ?? 2.4) * 1000;
}

/** Fire the next queued report, then schedule the one after (staggered; loops while running). */
function volley(): void {
  clearTimeout(timer);
  if (paused || !selected) return;
  const from = geoAll.get(selected);
  const mine = placed(reports.get(selected) ?? []);
  if (!from || mine.length === 0) return;
  if (queue.length === 0) queue = [...mine];
  const next = queue.shift()!;
  shoot(from, next);
  const gap = Math.max(120, Math.min(900, (flightMs() * 1.5) / Math.max(4, Math.min(mine.length, 24))));
  timer = setTimeout(volley, queue.length === 0 ? gap + flightMs() : gap);
}

/** Fibre paths by monitor and relay place: the network does not change. */
const routes = new Map<string, LonLat[]>();
function fibrePath(from: LonLat, to: LonLat): LonLat[] {
  const key = `${from}|${to}`;
  let line = routes.get(key);
  if (!line) routes.set(key, (line = fibreRoute(from, to).line));
  return line;
}

function shoot(from: LonLat, report: Observation): void {
  const to = decodeGeohash(report.geohash);
  if (!to) return;
  const land = () => {
    const row = rows.get(report.url);
    if (!row) return;
    row.classList.remove('hit');
    void row.offsetWidth;
    row.classList.add('hit');
  };
  if (bound.values.animation === 'fibre') globe.fire(from, to, 'warn', land, { path: fibrePath(from, to), duration: pingMs(report, flightMs()) });
  else globe.fire(from, to, 'warn', land);
}

function paintList(): void {
  const mine = reports.get(selected) ?? [];
  listHead.firstElementChild!.textContent = `reports (${mine.length})`;
  rows = new Map();
  list.replaceChildren(
    ...mine.map((o) => {
      const row = h(
        'div',
        { class: 'side-row', 'data-url': o.url },
        h('span', { class: `dot${o.geohash ? '' : ' stale'}` }),
        link('monitor-globe', 'relay', { url: o.url }, shortUrl(o.url), { title: o.url }),
        h('span', { class: 'r num' }, o.rtt.open === null ? '–' : String(o.rtt.open)),
        h('span', { class: 'r muted' }, o.countryCode ?? '–'),
      );
      rows.set(o.url, row);
      return row;
    }),
  );
  if (mine.length === 0) list.append(h('div', { class: 'muted side-empty' }, 'no reports from this monitor'));
}

function select(pubkey: string, remember = true): void {
  if (!pubkey) return;
  selected = pubkey;
  if (remember) savePrefs(SELECTION, { monitor: pubkey }, 0);
  const m = monitors.find((x) => x.pubkey === pubkey);
  chosen.replaceChildren('◎ ', who(pubkey), m?.country ? ` ${m.country}` : '');
  chosen.title = npubOf(pubkey);
  chosen.dataset.monitor = pubkey;
  const at = geoAll.get(pubkey);
  const beacons = new Map(geo);
  if (at) beacons.set(pubkey, at);
  globe.setBeacons([...beacons].map(([id, where]) => ({ id, at: where, selected: id === pubkey })));
  if (at) globe.focus(at);
  paintList();
  queue = [];
  volley();
  stopLive?.();
  try {
    stopLive = subscribeReports({ monitors: [pubkey] }, (report) => {
      const o = report.observation;
      if (!o || o.monitor !== selected) return;
      const mine = reports.get(selected) ?? [];
      reports.set(selected, [o, ...mine.filter((x) => x.url !== o.url)]);
      paintList();
      const from = geoAll.get(selected);
      if (from && !paused) shoot(from, o);
    });
  } catch {
    stopLive = undefined;
  }
}

globe.onPick((id) => {
  if (id && geo.has(id)) select(id);
});

let pending: string | null = null;
onOpen('monitor-globe', ({ params }) => {
  const want = (params.monitor ?? '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(want)) return;
  if (monitors.length === 0) pending = want;
  else if (geoAll.has(want)) select(want);
  else app.status(`monitor ${displayName(want)} publishes no location, so it has no beacon`);
});

try {
  app.status('reading monitors…');
  const loaded = await loadMonitors();
  monitors = loaded.items;
  geoAll = new Map(monitors.flatMap((m) => {
    const at = decodeGeohash(m.geohash);
    return at ? [[m.pubkey, at] as [string, LonLat]] : [];
  }));
  if (geoAll.size === 0) {
    app.status('no monitor publishes a location (g tag)');
  } else {
    const observed = await loadObservations({ monitors: [...geoAll.keys()] });
    reports = reportsBy(observed.items);
    const placed = monitors.filter((m) => geoAll.has(m.pubkey));
    // a snapshot shell is judged as of its newest event, not as of now (kit/activity.ts)
    const active = await loadActivity(placed, observed.items, referenceTime(placed, observed.items));
    geo = new Map([...geoAll].filter(([pubkey]) => active.has(pubkey)));
    hint.textContent = `${geo.size} active monitors with geo · click a beacon`;
    hint.title = `${geoAll.size - geo.size} inactive monitors (nothing within twice their frequency) are not shown`;
    globe.setBeacons([...geo].map(([id, at]) => ({ id, at })));
    const stored = (await loadPrefs(SELECTION, { monitor: '' })).monitor;
    const first = [pending && geoAll.has(pending) ? pending : null, stored && geo.has(stored) ? stored : null].find((k): k is string => !!k) ?? pickDefault([...geo.keys()], reports);
    select(first, first === pending);
    app.status(observed.incomplete && (reports.get(first)?.length ?? 0) === 0 ? 'some monitor data did not arrive' : '');
  }
} catch (error) {
  app.status(error instanceof NoOutbox ? error.message : `Could not read monitor data: ${String(error)}`, 'error');
}
app.ready();
