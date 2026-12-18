// Monitor globe: monitors that publish a geohash are beacons. A selected
// monitor's 30166 reports leave it on great-circle arcs and land where that
// monitor places each relay. A side list shows the reports and links to `relay`.
// Only active monitors (kit/activity.ts) are beacons or the default; one the
// user picked or an intent opened is shown anyway.
//
// Modes: `one` monitor; `many` at once, each in its colour, never fewer than one;
// `cycle`, each active monitor in turn. Projection: a globe, or the same surface
// unrolled into a flat map (kit/globe/unroll.ts). Animation: `projectile` flies
// each report on an arc; `fibre` sends it along the long-haul fibre network and
// back in its measured open RTT. Layers other than `monitor` plot relays and
// monitors at rest (src/layers.ts), as monitor-map did.
//
// Everything the user does is remembered (NAP-STORAGE): the settings
// (src/params.ts), the selection and where the globe was left. NAP-CONFIG sets
// what it starts with where the user has set nothing. src/intent.ts is what
// other napplets can ask for.

import { boot } from '../kit/app.ts';
import { loadMonitors, loadObservations, NoOutbox, subscribeReports } from '../kit/data.ts';
import { loadActivity, referenceTime } from '../kit/activity.ts';
import { h, s as svg } from '../kit/dom.ts';
import { displayName, npubOf, who } from '../kit/identity.ts';
import { indexerEditor, startIndexers } from '../kit/indexers.ts';
import { decodeGeohash, type LonLat } from '../kit/geo.ts';
import { createGlobe, reducedMotion, type Beacon, type GlobePoint } from '../kit/globe/index.ts';
import { FIBRE_EDGES, fibreRoute } from '../kit/globe/fibre.ts';
import { bindParams } from '../kit/globe/params.ts';
import { link, onOpen, openNapplet } from '../kit/links.ts';
import { shortUrl, type Monitor, type Observation } from '../kit/nip66.ts';
import { loadStored, savePrefs } from '../kit/prefs.ts';
import { onColours } from '../kit/theme.ts';
import { relayHex } from '../kit/tint.ts';
import { segmented, spacer } from '../kit/toolbar.ts';
import { commandOf, pubkeysOf, type Command } from './src/intent.ts';
import { askOf, plot, reportsFor, type Plot } from './src/layers.ts';
import { cleanSelection, cycleOrder, enter, interleave, nextOf, pickDefault, pingMs, placed, press, replace, reportsBy, shown, slots, type Mode, type Selection } from './src/model.ts';
import { PARAMS, type Settings } from './src/params.ts';
import { baseCell, groupMarks, groupOf, levelOf, splitLevel, ungrouped, zoomOfLevel, type Group, type Mark } from './src/groups.ts';
import { onMapKey, type KeyMarker } from './src/keyboard.ts';
import { SCHEDULE_WORDS, scheduleOf, Session } from './src/seen.ts';
import { placeTip } from './src/tooltip.ts';
import { panStep, resetView, zoomStep } from './src/zoom.ts';
import './styles.css';

const NAME = 'monitor-globe';
const SELECTION = 'monitor-globe:selection';
const SETTINGS = 'monitor-globe:params';
const VIEW = 'monitor-globe:view';
/** Each monitor's colour in many mode, after the warning colour every other mode uses: clear of the map's green and the beacons' cyan. */
const COLOURS = { dark: ['#ff7ad9', '#8fa8ff', '#ffe45c', '#c79bff', '#ff8a5c'], light: ['#b0187f', '#2b49c9', '#6f6200', '#6a2bc0', '#b8321a'] };

const app = await boot();
app.root.classList.add('mg');
const scheme = () => (document.documentElement.dataset.scheme === 'light' ? 'light' : 'dark');

// ---- settings: the panel, the shell's settings (one NAP-CONFIG schema, with the indexer relays) and what is remembered
const indexers = await startIndexers({ config: false });
const bound = await bindParams(SETTINGS, PARAMS, (values) => applySettings(values as unknown as Settings), indexers.config);
let now = { ...bound.values } as unknown as Settings;

// ---- toolbar
const pause = h('button', { class: 'btn pri', type: 'button', 'data-testid': 'pause' });
const chosen = h('button', { class: 'chip mg-chosen', type: 'button', 'data-testid': 'selected', 'aria-haspopup': 'true', 'aria-expanded': 'false', 'aria-controls': 'mg-picker' }, '…');
const modes = segmented<Mode>([{ value: 'one', label: 'one', title: 'One monitor' }, { value: 'many', label: 'many', title: 'Several monitors at once' }, { value: 'cycle', label: 'cycle', title: 'Each active monitor in turn' }], now.mode, (mode) => bound.set({ mode }), 'Mode');
modes.el.classList.add('hide-compact');
modes.el.dataset.testid = 'modes';
const hint = h('span', { class: 'count hide-compact mg-hint', 'data-testid': 'hint' });
const projections = segmented<Settings['projection']>([{ value: 'globe', label: '3D', title: 'Globe' }, { value: 'flat', label: 'flat', title: 'Unroll into a flat map' }], now.projection, (projection) => bound.set({ projection }), 'Projection');
projections.el.classList.add('hide-tiny');
projections.el.dataset.testid = 'projections';
const listButton = h('button', { class: 'btn hide-compact', type: 'button', 'data-testid': 'list-toggle', title: 'Relays list', 'aria-label': 'Relays list' }, '☰');
const gear = h('button', { class: 'btn', type: 'button', 'data-testid': 'gear', title: 'Globe controls', 'aria-label': 'Globe controls' }, '⚙');
app.toolbar.append(pause, chosen, modes.el, spacer(), hint, projections.el, listButton, gear);

// ---- body: the globe and, beside it, the reports
const KEYS_HELP = 'Arrow keys move between markers, Shift and arrows pan, plus and minus zoom, 0 resets, Enter opens.';
const stage = h('div', { class: 'globe-stage', 'data-testid': 'stage', tabindex: '0', role: 'application', 'aria-roledescription': 'map', 'aria-label': `Map. ${KEYS_HELP}` });
const listHead = h('div', { class: 'side-head' }, h('span', { 'data-testid': 'reports-count' }, 'reports'), h('span', { class: 'r' }, 'open'), h('span', { class: 'r' }, 'cc'));
const list = h('div', { class: 'side-rows', 'data-testid': 'reports' });
const side = h('aside', { class: 'side hide-compact', 'aria-label': 'Reports', 'data-testid': 'relays-list' }, listHead, list);
const panel = h('div', { class: 'overlay mg-panel', hidden: true }, bound.panel, indexerEditor(indexers));
const picker = h('div', { class: 'overlay mg-picker', id: 'mg-picker', role: 'group', 'aria-label': 'Monitors', 'data-testid': 'picker', hidden: true });
const legend = h('div', { class: 'mg-legend', 'data-testid': 'legend' });
const tip = h('div', { class: 'mg-tip', 'data-testid': 'tip', role: 'tooltip', hidden: true });
// above the canvas: rings, group counts and the focused marker's ring (src/groups.ts, src/seen.ts)
const marksLayer = svg('svg', { class: 'mg-marks', 'aria-hidden': 'true', 'data-testid': 'marks' });
const zoomButton = (testid: string, text: string, label: string) => h('button', { class: 'btn', type: 'button', 'data-testid': testid, title: label, 'aria-label': label }, text);
const zoomIn = zoomButton('zoom-in', '+', 'Zoom in');
const zoomOut = zoomButton('zoom-out', '−', 'Zoom out');
const zoomReset = zoomButton('zoom-reset', '⟲', 'Reset the view');
const zoomBar = h('div', { class: 'mg-zoom', role: 'group', 'aria-label': 'Zoom' }, zoomIn, zoomOut, zoomReset);
const groupList = h('div', { class: 'overlay mg-list', role: 'dialog', 'data-testid': 'group-list', hidden: true });
const said = h('div', { class: 'mg-sr', 'aria-live': 'polite', 'data-testid': 'map-live' });
const wrap = h('div', { class: 'mg-wrap' }, h('div', { class: 'mg-globe' }, stage, marksLayer, legend, zoomBar, panel, picker, groupList, tip, said), side);
app.body.prepend(wrap);

const globe = createGlobe(stage, now);
globe.setNetwork(FIBRE_EDGES.map((edge) => edge.line));

let noticeTimer: ReturnType<typeof setTimeout> | undefined;
/** Say something for a moment. */
function notice(text: string): void {
  clearTimeout(noticeTimer);
  app.status(text);
  noticeTimer = setTimeout(() => app.status(''), 6000);
}

// ---- state
let monitors: Monitor[] = [];
/** Active monitors with a place: the beacons. */
let geo = new Map<string, LonLat>();
/** Every monitor with a place. */
let geoAll = new Map<string, LonLat>();
let reports = new Map<string, Observation[]>();
let selection: Selection = { monitor: '', monitors: [] };
let slotOf = new Map<string, number>();
let order: string[] = [];
/** The data is in and a monitor is shown; before that, intents and setting changes only wait. */
let ready = false;
let plotted: Plot | null = null;
let rows = new Map<string, HTMLElement>();
let queue: Observation[] = [];
let volleyTimer: ReturnType<typeof setTimeout> | undefined;
let cycleTimer: ReturnType<typeof setTimeout> | undefined;
let live: { key: string; stop: () => void } | undefined;
/** The reports layer's beacons, as markers. */
let beaconMarks: Mark[] = [];
/** What arrived live this session (the rings), from the moment the data is in. */
const session = new Session();
/** The marker the keyboard is on (a group's id, or a marker's), and one of its members, to find it again when the groups change. */
let focusId: string | null = null;
let focusMember: string | null = null;

const nothingPlotted = () => !!plotted && plotted.relays.length + plotted.monitors.size === 0;
const layerNow = () => askOf(now).layer;
const ids = () => shown(selection, now.mode);
const colourFor = (pubkey: string): string => {
  const slot = now.mode === 'many' ? (slotOf.get(pubkey) ?? 0) : 0;
  const palette = COLOURS[scheme()];
  return slot === 0 ? 'warn' : palette[(slot - 1) % palette.length];
};
const cssColour = (colour: string) => (colour === 'warn' ? 'var(--warn)' : colour);

// ---- what is remembered besides the settings
const rememberView = () => {
  // a layer fitted to its relays is the host's view, not where the user left the globe
  if (plotted?.fit) return;
  const { lon, lat } = globe.view();
  savePrefs(VIEW, { lon, lat });
};
globe.onView((view) => {
  if (!plotted?.fit) bound.set({ zoom: view.zoom });
  rememberView();
});

// ---- settings in force
function chrome(): void {
  pause.textContent = now.paused ? '▶' : '❚❚';
  pause.title = now.paused ? 'Resume' : 'Pause';
  pause.setAttribute('aria-label', pause.title);
  pause.setAttribute('aria-pressed', String(now.paused));
  modes.set(now.mode);
  projections.set(now.projection);
  const layer = layerNow();
  const reporting = layer === 'monitor';
  const listed = now['relays-list'] === 'show';
  app.root.dataset.layer = layer;
  app.root.dataset.mode = now.mode;
  app.root.classList.toggle('no-toolbar', !now.toolbar);
  app.root.classList.toggle('no-texture', !now.texture);
  app.toolbar.hidden = !now.toolbar;
  for (const el of [chosen, modes.el, listButton]) el.hidden = !reporting;
  side.hidden = !reporting || !listed;
  wrap.classList.toggle('no-side', side.hidden);
  listButton.setAttribute('aria-pressed', String(listed));
  panel.hidden = !now.controls;
  gear.setAttribute('aria-expanded', String(now.controls));
  stage.dataset.animation = now.animation;
  legend.hidden = !now.legend;
  const keys = reporting
    ? [['mon', 'monitor'], ['sel', 'selected'], ['rel', 'its report lands'], ['seen', 'seen live']]
    : layer === 'monitors'
      ? [['sched-frequent', SCHEDULE_WORDS.frequent], ['sched-hourly', SCHEDULE_WORDS.hourly], ['sched-slow', SCHEDULE_WORDS.slow], ['active', 'published just now']]
      : [['online', 'online'], ['stale', 'stale'], ['offline', 'offline'], ['mon', 'monitor'], ['seen', 'seen live']];
  legend.replaceChildren(...keys.map(([kind, text]) => h('span', { 'data-key': kind }, h('i', { class: `k ${kind}` }), text)));
  if (!reporting) showPicker(false);
}

/** A setting changed: from a control here, the shell's settings or an intent. */
function applySettings(next: Settings): void {
  const before = now;
  now = next;
  const changed = (...keys: (keyof Settings)[]) => keys.some((key) => before[key] !== next[key]);
  const { zoom, ...params } = next;
  globe.setParams(changed('zoom') ? { ...params, zoom } : params);
  chrome();
  if (changed('paused')) {
    applyPause();
    if (now.paused) rememberView();
  }
  if (!ready) return;
  if (changed('mode')) {
    selection = enter(selection, now.mode);
    saveSelection();
  }
  if (changed('monitors')) {
    const wanted = pubkeysOf(now.monitors).pubkeys.filter((p) => geoAll.has(p));
    if (wanted.length) {
      selection = replace(selection, now.mode, wanted);
      saveSelection();
    }
  }
  const reporting = layerNow() === 'monitor';
  if (changed('layer', 'relay', 'places') || (!reporting && changed('monitors', 'tint', 'marker'))) void showLayer();
  else if (reporting && changed('mode', 'monitors')) present({ focus: changed('monitors') || now.mode !== 'many' });
  else if (reporting && changed('cycle', 'paused')) {
    schedule();
    volley();
  }
}

/** Paused, or a layer fitted to its places: the globe holds still. */
const applyPause = () => globe.setPaused(now.paused || !!plotted?.fit || !!focusId || !groupList.hidden);

// ---- reports on their way
/** Fire the next queued report, then schedule the one after (staggered; loops while running). */
function volley(): void {
  clearTimeout(volleyTimer);
  if (now.paused || layerNow() !== 'monitor') return;
  const mine = ids().filter((id) => geoAll.has(id)).map((id) => placed(reports.get(id) ?? []));
  const total = mine.reduce((sum, l) => sum + l.length, 0);
  if (total === 0) return;
  if (queue.length === 0) queue = interleave(mine);
  shoot(queue.shift()!);
  const flight = now.flight * 1000;
  const gap = Math.max(120, Math.min(900, (flight * 1.5) / Math.max(4, Math.min(total, 24))));
  volleyTimer = setTimeout(volley, queue.length === 0 ? gap + flight : gap);
}

/** Fibre paths by monitor and relay place: the network does not change. */
const routes = new Map<string, LonLat[]>();
function fibrePath(from: LonLat, to: LonLat): LonLat[] {
  const key = `${from}|${to}`;
  let line = routes.get(key);
  if (!line) routes.set(key, (line = fibreRoute(from, to).line));
  return line;
}

function shoot(report: Observation): void {
  const from = geoAll.get(report.monitor);
  const to = decodeGeohash(report.geohash);
  if (!from || !to) return;
  const land = () => {
    const row = rows.get(`${report.monitor}|${report.url}`);
    if (!row) return;
    row.classList.remove('hit');
    void row.offsetWidth;
    row.classList.add('hit');
  };
  const path = now.animation === 'fibre' ? { path: fibrePath(from, to), duration: pingMs(report, now.flight * 1000) } : {};
  globe.fire(from, to, colourFor(report.monitor), land, { id: report.url, ...path });
}

/** Follow the shown monitors' new reports. */
function follow(): void {
  const key = layerNow() === 'monitor' ? [...ids()].sort().join(',') : '';
  if (live?.key === key) return;
  live?.stop();
  live = undefined;
  if (!key) return;
  try {
    live = {
      key,
      stop: subscribeReports({ monitors: ids() }, ({ observation: o }) => {
        if (!o || !ids().includes(o.monitor)) return;
        reports.set(o.monitor, [o, ...(reports.get(o.monitor) ?? []).filter((x) => x.url !== o.url)]);
        paintListSoon();
        if (!now.paused) shoot(o);
      }),
    };
  } catch {
    live = undefined;
  }
}

// ---- the list
let listFrame = 0;
/** Several monitors report in bursts: paint once a frame. */
function paintListSoon(): void {
  listFrame ||= requestAnimationFrame(() => {
    listFrame = 0;
    paintList();
  });
}

function paintList(): void {
  const several = now.mode === 'many';
  const mine = ids().flatMap((id) => reports.get(id) ?? []);
  if (ids().length > 1) mine.sort((a, b) => b.seen - a.seen || a.url.localeCompare(b.url));
  listHead.firstElementChild!.textContent = `reports (${mine.length})`;
  rows = new Map();
  list.replaceChildren(
    ...mine.map((o) => {
      const dot = h('span', { class: `dot${o.geohash ? '' : ' stale'}`, title: several ? displayName(o.monitor) : null });
      if (several) dot.style.cssText = `background:${cssColour(colourFor(o.monitor))};box-shadow:none;opacity:${o.geohash ? 1 : 0.4}`;
      const row = h(
        'div',
        { class: 'side-row', 'data-url': o.url, 'data-monitor': o.monitor },
        dot,
        link(NAME, 'relay', { url: o.url }, shortUrl(o.url), { title: o.url }),
        h('span', { class: 'r num' }, o.rtt.open === null ? '–' : String(o.rtt.open)),
        h('span', { class: 'r muted' }, o.countryCode ?? '–'),
      );
      rows.set(`${o.monitor}|${o.url}`, row);
      return row;
    }),
  );
  if (mine.length === 0) list.append(h('div', { class: 'muted side-empty' }, ids().length > 1 ? 'no reports from these monitors' : 'no reports from this monitor'));
}

// ---- the monitors: the chip, and the picker it opens
const countryOf = (pubkey: string) => monitors.find((m) => m.pubkey === pubkey)?.country ?? '';

function paintChosen(): void {
  const set = ids();
  const first = set.includes(selection.monitor) ? selection.monitor : set[0];
  if (!first) return;
  const country = countryOf(first);
  const ring = h('span', { class: 'mg-ring' }, '◎');
  ring.style.color = cssColour(colourFor(first));
  chosen.replaceChildren(ring, who(first), country ? ` ${country}` : '', set.length > 1 ? h('b', {}, `+${set.length - 1}`) : '');
  chosen.title = set.map(npubOf).join('\n');
  chosen.dataset.monitor = first;
  chosen.dataset.monitors = set.join(',');
  stage.dataset.monitors = String(set.length);
}

function paintPicker(): void {
  if (picker.hidden) return;
  const set = ids();
  const many = now.mode === 'many';
  const focused = picker.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.pick : undefined;
  const all = [...new Set([...order, ...set])];
  picker.replaceChildren(
    h('div', { class: 'sec' }, many ? 'monitors shown' : 'monitor shown'),
    ...all.map((pubkey) => {
      const on = set.includes(pubkey);
      const last = many && on && set.length === 1;
      const mark = h('i', { class: 'mg-mark' });
      if (on) mark.style.cssText = `background:${cssColour(colourFor(pubkey))};border-color:${cssColour(colourFor(pubkey))}`;
      return h(
        'button',
        { type: 'button', class: 'mg-pick', 'data-pick': pubkey, 'aria-pressed': String(on), 'aria-disabled': last ? 'true' : null, title: last ? 'At least one monitor stays selected' : npubOf(pubkey), onclick: () => tapMonitor(pubkey, true) },
        mark, who(pubkey), h('span', { class: 'muted' }, countryOf(pubkey)), h('span', { class: 'r num muted' }, String(reports.get(pubkey)?.length ?? 0)),
      );
    }),
  );
  if (focused) picker.querySelector<HTMLElement>(`[data-pick="${focused}"]`)?.focus();
}

function showPicker(open: boolean): void {
  picker.hidden = !open;
  chosen.setAttribute('aria-expanded', String(open));
  paintPicker();
}

function tapMonitor(pubkey: string, fromPicker = false): void {
  const next = press(selection, now.mode, pubkey);
  if (next === selection) {
    if (now.mode === 'many') notice('at least one monitor stays selected');
    return;
  }
  const added = now.mode !== 'many' || next.monitors.length > ids().length;
  selection = next;
  saveSelection();
  // picking several on the globe itself: it stays where it is
  present({ focus: added && (fromPicker || now.mode !== 'many') });
  if (fromPicker && now.mode !== 'many') showPicker(false);
}

const saveSelection = () => savePrefs(SELECTION, selection, 0);

/** Draw the reports layer for the selection as it is. `step`: cycle mode moved on, not the user, so nothing is saved. */
function present({ focus, smooth = true, step = false }: { focus: boolean; smooth?: boolean; step?: boolean }): void {
  const set = ids();
  slotOf = slots(slotOf, set);
  const beacons = new Map(geo);
  for (const id of set) if (geoAll.has(id)) beacons.set(id, geoAll.get(id)!);
  globe.setBeacons([...beacons].map(([id, at]) => {
    const colour = colourFor(id);
    return { id, at, selected: set.includes(id), color: set.includes(id) && colour !== 'warn' ? colour : undefined };
  }));
  const at = geoAll.get(selection.monitor);
  if (focus && at) {
    globe.focus(at, smooth);
    if (!step) rememberView();
  }
  const turn = now.mode === 'cycle' ? `next in turn every ${now.cycle}s` : now.mode === 'many' ? 'click beacons to add or remove' : 'click a beacon';
  hint.textContent = `${geo.size} active monitors with geo · ${turn}`;
  hint.title = `${hint.textContent}\n${geoAll.size - geo.size} inactive monitors (nothing within twice their frequency) are not shown`;
  beaconMarks = [...beacons].map(([id, at]) => ({ id, at, kind: 'monitor' as const }));
  marksDirty = true;
  paintChosen();
  paintPicker();
  paintList();
  queue = [];
  volley();
  follow();
  schedule();
}

// ---- cycle mode
function schedule(): void {
  clearTimeout(cycleTimer);
  chosen.classList.remove('cycling');
  if (now.mode !== 'cycle' || now.paused || layerNow() !== 'monitor' || order.length < 2) return;
  chosen.style.setProperty('--cycle', `${now.cycle}s`);
  void chosen.offsetWidth;
  chosen.classList.add('cycling');
  cycleTimer = setTimeout(() => {
    selection = { ...selection, monitor: nextOf(order, selection.monitor) };
    present({ focus: true, step: true });
  }, now.cycle * 1000);
}

// ---- the other layers
const counted = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;
let run = 0;
async function showLayer(start = false): Promise<void> {
  const mine = ++run;
  const ask = askOf(now);
  const fitted = !!plotted?.fit;
  if (ask.layer === 'monitor') {
    plotted = null;
    delete stage.dataset.relays;
    globe.setPoints([]);
    applyPause();
    if (fitted) globe.setView({ zoom: now.zoom });
    if (!start) present({ focus: true });
    return;
  }
  clearTimeout(volleyTimer);
  clearTimeout(cycleTimer);
  follow();
  const need = reportsFor(ask);
  let observed: Observation[] = [];
  try {
    observed = need === 'all' ? (await loadObservations()).items : need.length ? (await loadObservations({ monitors: need })).items : [];
  } catch (error) {
    if (mine === run) notice(`Could not read the relays: ${String(error)}`);
    return;
  }
  if (mine !== run) return;
  const located = monitors.filter((m) => geoAll.has(m.pubkey));
  plotted = plot(ask, geoAll, new Set(geo.keys()), observed, referenceTime(located, observed));
  paintPlot();
  applyPause();
  if (plotted.fit) globe.setView(plotted.fit);
  else if (fitted) globe.setView({ zoom: now.zoom });
  const { relays, monitors: near, empty } = plotted;
  stage.dataset.relays = String(relays.length);
  stage.dataset.monitors = String(near.size);
  hint.textContent = [relays.length || ask.layer !== 'monitors' ? counted(relays.length, 'relay') : '', counted(near.size, 'monitor')].filter(Boolean).join(' · ');
  hint.title = hint.textContent;
  if (nothingPlotted()) app.status(empty);
  else if (!start) app.status('');
}

/** The layer's points and beacons; those merged into a group are drawn as its badge, not each on its own (regroup). */
let plotPoints: GlobePoint[] = [];
let plotBeacons: Beacon[] = [];
function paintPlot(): void {
  if (!plotted) return;
  const marker = /^#[0-9a-f]{6}$/i.test(now.marker) ? now.marker : undefined;
  globe.setPoints(plotPoints = plotted.relays.map((r) => ({ id: r.url, at: r.at, color: now.tint ? relayHex(r.url, scheme()) : 'primary', exact: true, alpha: { online: 1, stale: 0.65, offline: 0.35 }[r.state], size: now.pointSize * (plotted!.fit ? 1.8 : 1) })));
  globe.setBeacons(plotBeacons = [...plotted.monitors].map(([id, at]) => ({ id, at, color: marker })));
  marksDirty = true;
}

// ---- controls
pause.addEventListener('click', () => bound.set({ paused: !now.paused }));
listButton.addEventListener('click', () => bound.set({ 'relays-list': now['relays-list'] === 'show' ? 'hide' : 'show' }));
gear.addEventListener('click', () => bound.set({ controls: !now.controls }));
chosen.addEventListener('click', () => showPicker(picker.hidden));
app.root.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (!picker.hidden) {
    showPicker(false);
    chosen.focus();
  } else if (now.controls && now.toolbar) {
    bound.set({ controls: false });
    gear.focus();
  }
});
// ---- the map's markers: groups by zoom level, rings, tooltips, the keyboard (src/groups.ts, src/seen.ts, src/keyboard.ts)
let marksDirty = true;
let groups: Group[] = [];
let groupKey = '';
let base = 1;
let level = 0;
/** Each group's place on screen this frame. */
let onScreen = new Map<string, { x: number; y: number; front: boolean }>();
/** Relays seen a moment ago: their ring pings once (not under reduced motion). */
const fresh = new Set<string>();
const still = reducedMotion();
const isRelay = (id: string) => /^wss?:/i.test(id);
const frameSize = () => ({ width: stage.clientWidth, height: stage.clientHeight });

function currentMarks(): Mark[] {
  if (!plotted) return beaconMarks;
  return [...plotted.relays.map((r) => ({ id: r.url, at: r.at, kind: 'relay' as const })), ...[...plotted.monitors].map(([id, at]) => ({ id, at, kind: 'monitor' as const }))];
}

/** Relays the reports layer lands that were seen live: their rings. */
function seenSpots(): Mark[] {
  if (plotted) return [];
  const out = new Map<string, Mark>();
  for (const id of ids()) for (const o of reports.get(id) ?? []) {
    const at = session.seen(o.url) ? decodeGeohash(o.geohash) : null;
    if (at) out.set(o.url, { id: o.url, at, kind: 'relay' });
  }
  return [...out.values()];
}

const seenIn = (g: Group) => (g.kind === 'relay' ? g.members.filter((m) => session.seen(m.id)).length : 0);
const activeIn = (g: Group) => (g.kind === 'monitor' && layerNow() === 'monitors' ? g.members.filter((m) => session.active(m.id)).length : 0);
const groupRadius = (g: Group) => Math.min(16, 8 + 2 * Math.log2(g.members.length));

/** Words for a marker or group: its tooltip and what a screen reader hears on focus. */
function describe(g: Group): { title: string | Node; name: string; lines: string[]; hint: string } {
  const n = g.members.length;
  if (n === 1) {
    const { id } = g.members[0];
    if (isRelay(id)) {
      const state = plotted?.relays.find((r) => r.url === id)?.state;
      return { title: shortUrl(id), name: shortUrl(id), lines: [state ?? '', session.seen(id) ? 'seen live' : ''].filter(Boolean), hint: 'Enter opens it' };
    }
    const lines = layerNow() === 'monitors' ? [SCHEDULE_WORDS[scheduleOf(monitors.find((m) => m.pubkey === id))]] : [];
    if (layerNow() === 'monitors' && session.active(id)) lines.push('published just now');
    return { title: who(id), name: `monitor ${displayName(id)}`, lines, hint: layerNow() === 'monitor' ? 'Enter picks it' : '' };
  }
  const [seen, active] = [seenIn(g), activeIn(g)];
  const title = `${n} ${g.kind}s`;
  return { title, name: title, lines: [seen ? `${seen} seen live` : '', active ? `${active} published just now` : ''].filter(Boolean), hint: g.splittable ? 'click or Enter zooms in' : 'click or Enter lists them' };
}

/** The groups again when the marks, the level or the cell size changed. */
function regroup(): void {
  const { lon, lat, zoom } = globe.view();
  const a = globe.screenOf([lon, lat]);
  const b = globe.screenOf([lon, Math.max(-89, Math.min(89, lat + (lat > 80 ? -1 : 1)))]);
  const perDegree = Math.hypot(b.x - a.x, b.y - a.y);
  if (perDegree > 0) base = Math.round(baseCell(perDegree, zoom) * 50) / 50;
  level = levelOf(zoom);
  const key = `${level}|${base}`;
  if (!marksDirty && key === groupKey) return;
  marksDirty = false;
  groupKey = key;
  const marks = currentMarks();
  // the reports layer's few beacons never group: a click picks a monitor
  groups = plotted ? groupMarks(marks, level, base) : ungrouped(marks);
  if (plotted) {
    const lone = new Set(groups.filter((g) => g.members.length === 1).map((g) => g.id));
    globe.setPoints(plotPoints.filter((p) => lone.has(p.id)));
    globe.setBeacons(plotBeacons.filter((b) => lone.has(b.id)));
  }
  const was = focusId;
  stage.dataset.groups = String(groups.filter((g) => g.members.length > 1).length);
  stage.dataset.level = String(level);
  drawMarks();
  // the keyboard's marker in its new group: its tooltip and what is said follow
  if (was) focus((focusMember && groupOf(groups, focusMember)?.id) || (groups.some((g) => g.id === was) ? was : null));
}

/** A monitor drawn over the canvas, in the `marker` setting's colour (empty: the accent, from CSS). */
function monitorMark(id: string): SVGGElement {
  const el = svg('g', { class: 'mg-mon', 'data-testid': 'monitor-mark', 'data-id': id }, svg('circle', { r: 5 }), svg('circle', { class: 'dot', r: 1.6 }));
  if (/^#[0-9a-f]{6}$/i.test(now.marker)) el.style.setProperty('--mon', now.marker);
  return el;
}

type Drawn = { el: SVGGElement; at: LonLat; id: string };
let drawn: Drawn[] = [];
const focusRing = svg('circle', { class: 'mg-focus', r: 10, 'data-testid': 'focus-ring' });
const focusMark = svg('g', { class: 'mg-mark-at', visibility: 'hidden' }, focusRing);

/** The SVG for each group and ring; `placeMarks` moves them every frame. */
function drawMarks(): void {
  drawn = [];
  const items: SVGGElement[] = [];
  const add = (id: string, at: LonLat, ...children: SVGElement[]) => {
    const el = svg('g', { class: 'mg-mark-at', 'data-id': id }, ...children);
    drawn.push({ el, at, id });
    items.push(el);
  };
  const ping = (id: string) => (fresh.has(id) && !still ? ' mg-ping' : '');
  for (const g of groups) {
    const n = g.members.length;
    const seen = seenIn(g);
    const active = activeIn(g);
    const r = n > 1 ? groupRadius(g) : 0;
    const parts: SVGElement[] = [];
    if (n === 1 && g.kind === 'monitor' && layerNow() === 'monitors') {
      const schedule = scheduleOf(monitors.find((m) => m.pubkey === g.id));
      parts.push(svg('circle', { class: `mg-sched mg-sched-${schedule}`, r: 9, 'data-testid': 'schedule-ring', 'data-id': g.id, 'data-schedule': schedule }));
    }
    if (seen) parts.push(svg('circle', { class: `mg-seen${g.members.some((m) => fresh.has(m.id)) ? ping(g.members.find((m) => fresh.has(m.id))!.id) : ''}`, r: n > 1 ? r + 3 : 7, 'data-testid': 'seen-ring', 'data-id': g.id, 'data-seen': seen }));
    if (active) parts.push(svg('circle', { class: 'mg-active', r: n > 1 ? r + 4 : 13, 'data-testid': 'active-ring', 'data-id': g.id, 'data-active': active }));
    // a lone monitor among relays: drawn again above the relays' badges, which would hide its beacon
    if (n === 1 && g.kind === 'monitor' && plotted?.relays.length) parts.push(monitorMark(g.id));
    if (n > 1) parts.push(svg('g', { class: `mg-group mg-group-${g.kind}`, 'data-testid': 'group', 'data-id': g.id, 'data-count': n, 'data-splittable': String(g.splittable) }, svg('circle', { r }), svg('text', { 'text-anchor': 'middle', dy: '0.35em' }, String(n))));
    if (parts.length) add(g.id, g.at, ...parts);
  }
  for (const spot of seenSpots()) add(spot.id, spot.at, svg('circle', { class: `mg-seen${ping(spot.id)}`, r: 7, 'data-testid': 'seen-ring', 'data-id': spot.id }));
  marksLayer.replaceChildren(...items, focusMark);
  placeMarks();
}

/** Move the overlay to where the surface is drawn now (it turns, pans and zooms). */
function placeMarks(): void {
  const { width, height } = frameSize();
  const inside = (p: { x: number; y: number; front: boolean }, margin: number) => p.front && p.x > -margin && p.y > -margin && p.x < width + margin && p.y < height + margin;
  onScreen = new Map(groups.map((g) => [g.id, globe.screenOf(g.at)]));
  for (const d of drawn) {
    const p = onScreen.get(d.id) ?? globe.screenOf(d.at);
    if (inside(p, 24)) {
      d.el.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`);
      d.el.removeAttribute('visibility');
    } else d.el.setAttribute('visibility', 'hidden');
  }
  const focused = focusId ? groups.find((g) => g.id === focusId) : undefined;
  const p = focused ? onScreen.get(focused.id) : undefined;
  if (focused && p && inside(p, 0)) {
    focusRing.setAttribute('r', String(focused.members.length > 1 ? groupRadius(focused) + 6 : 10));
    focusRing.dataset.for = focused.id;
    focusMark.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`);
    focusMark.removeAttribute('visibility');
    if (tip.dataset.via === 'key') placeTipAt(p);
  } else focusMark.setAttribute('visibility', 'hidden');
}

function frame(): void {
  requestAnimationFrame(frame);
  if (!ready || !stage.clientWidth) return;
  regroup();
  placeMarks();
}
requestAnimationFrame(frame);

// ---- tooltips: on hover, and on the marker the keyboard is on (src/tooltip.ts keeps them inside the frame)
function placeTipAt(at: { x: number; y: number }): void {
  const place = placeTip(at, { width: tip.offsetWidth, height: tip.offsetHeight }, frameSize());
  tip.style.left = `${place.left}px`;
  tip.style.top = `${place.top}px`;
  tip.dataset.place = place.place;
}

function showTip(g: Group | null, at: { x: number; y: number }, via: 'pointer' | 'key'): void {
  tip.hidden = !g;
  if (!g) return;
  tip.dataset.via = via;
  if (tip.dataset.for !== g.id) {
    tip.dataset.for = g.id;
    const { title, lines, hint } = describe(g);
    tip.replaceChildren(h('div', { class: 'mg-tip-title' }, title), ...lines.map((line) => h('div', { class: 'muted' }, line)), hint && g.members.length > 1 ? h('div', { class: 'muted mg-tip-hint' }, hint) : '');
  }
  placeTipAt(at);
}

/** The group or marker at (x, y) in the window: a group's badge first, then what the globe picked. */
function groupAt(id: string | null, x: number, y: number): Group | null {
  const box = stage.getBoundingClientRect();
  const [px, py] = [x - box.left, y - box.top];
  // a lone monitor drawn over a relays' badge is on top: it is what is under the pointer
  if (plotted?.relays.length) for (const g of groups) {
    if (g.members.length !== 1 || g.kind !== 'monitor') continue;
    const p = onScreen.get(g.id);
    if (p?.front && Math.hypot(p.x - px, p.y - py) <= 7) return g;
  }
  for (const g of groups) {
    if (g.members.length < 2) continue;
    const p = onScreen.get(g.id);
    if (p?.front && Math.hypot(p.x - px, p.y - py) <= groupRadius(g) + 2) return g;
  }
  if (!id) return null;
  return groupOf(groups, id) ?? { id, kind: isRelay(id) ? 'relay' : 'monitor', at: [0, 0], members: [{ id, at: [0, 0], kind: isRelay(id) ? 'relay' : 'monitor' }], splittable: false };
}

// ---- opening: a relay opens `relay` (NAP-INTENT); a beacon on the reports layer is picked. A monitor opens nowhere else: monitor-globe may not link to `monitor` (kit/registry.ts: monitor links here, and links go one way).
function openMember(id: string, origin: Element): void {
  if (isRelay(id)) void openNapplet(NAME, 'relay', { url: id }, origin);
  else if (layerNow() === 'monitor') tapMonitor(id);
}

/** A group: zoom in until it splits, or list its members when they are at one place. */
function act(g: Group): void {
  focusMember = g.members[0].id;
  if (g.members.length === 1) return openMember(g.members[0].id, stage);
  const split = g.splittable ? splitLevel(g.members, level, base) : null;
  if (split === null) return openList(g);
  const zoom = Math.max(globe.view().zoom, zoomOfLevel(split));
  globe.setView({ lon: g.at[0], lat: g.at[1], zoom });
  if (!plotted?.fit) bound.set({ zoom });
  rememberView();
}

let listFor: Group | null = null;
function openList(g: Group): void {
  listFor = g;
  tip.hidden = true;
  const close = h('button', { class: 'btn mg-list-close', type: 'button', 'data-testid': 'group-list-close', title: 'Close', 'aria-label': 'Close', onclick: () => closeList() }, '×');
  const { name } = describe(g);
  groupList.setAttribute('aria-label', `${name} at one place`);
  groupList.replaceChildren(
    h('div', { class: 'mg-list-head' }, h('span', { class: 'sec' }, `${name} here`), close),
    ...g.members.map((m) =>
      isRelay(m.id)
        ? h('button', { class: 'mg-item', type: 'button', 'data-testid': 'group-item', 'data-id': m.id, title: m.id, onclick: (e: Event) => openMember(m.id, e.currentTarget as Element) }, shortUrl(m.id))
        : h('div', { class: 'mg-item', 'data-testid': 'group-item', 'data-id': m.id }, who(m.id)),
    ),
  );
  groupList.hidden = false;
  const p = onScreen.get(g.id) ?? { x: stage.clientWidth / 2, y: stage.clientHeight / 2 };
  const place = placeTip(p, { width: groupList.offsetWidth, height: groupList.offsetHeight }, frameSize());
  groupList.style.left = `${place.left}px`;
  groupList.style.top = `${place.top}px`;
  applyPause();
  (groupList.querySelector<HTMLElement>('button.mg-item') ?? close).focus();
}

/** `restore`: the keyboard's marker and the map's focus come back (not when a click on the map closed it). */
function closeList(restore = true): boolean {
  if (groupList.hidden) return false;
  groupList.hidden = true;
  if (!restore) {
    listFor = null;
    applyPause();
    return true;
  }
  if (listFor) {
    focusMember = listFor.members[0].id;
    focus(listFor.id);
  }
  listFor = null;
  applyPause();
  stage.focus();
  return true;
}
groupList.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  event.preventDefault();
  event.stopPropagation();
  closeList();
});

/** The keyboard's marker: its ring, its tooltip and what is said of it. */
function focus(id: string | null): void {
  focusId = id;
  const g = id ? groups.find((x) => x.id === id) : undefined;
  if (g) focusMember = g.members[0].id;
  applyPause();
  const p = g ? onScreen.get(g.id) : undefined;
  if (g && p) {
    delete tip.dataset.for;
    showTip(g, p, 'key');
    const { name, lines, hint } = describe(g);
    said.textContent = [name, ...lines].join(', ') + (hint ? `. ${hint}.` : '.');
  } else {
    if (tip.dataset.via === 'key') tip.hidden = true;
    said.textContent = '';
  }
  stage.dataset.focus = id ?? '';
  placeMarks();
}

const zoomBy = (steps: number, at?: { x: number; y: number }) => globe.zoomTo(zoomStep(globe.view().zoom, steps), at);
function resetMap(): void {
  const next = resetView(now.projection, plotted?.fit ?? null, globe.view().lon);
  globe.setView(next);
  if (!plotted?.fit) bound.set({ zoom: next.zoom });
  rememberView();
}

stage.addEventListener('keydown', (event) => {
  if (event.target !== stage) return;
  const handled = onMapKey(event, {
    markers: () => {
      const { width, height } = frameSize();
      return groups.flatMap((g): KeyMarker[] => {
        const p = onScreen.get(g.id);
        return p?.front && p.x >= 0 && p.y >= 0 && p.x <= width && p.y <= height ? [{ id: g.id, x: p.x, y: p.y, members: g.members.map((m) => m.id), splittable: g.splittable }] : [];
      });
    },
    frame: frameSize,
    focused: () => focusId,
    focus,
    open: (id) => openMember(id, stage),
    zoomInto: (m) => act(groups.find((g) => g.id === m.id)!),
    list: (m) => openList(groups.find((g) => g.id === m.id)!),
    zoom: zoomBy,
    reset: resetMap,
    pan: (dir) => globe.panBy(...panStep(dir, stage.clientWidth, stage.clientHeight)),
    close: closeList,
  });
  if (handled) {
    event.preventDefault();
    event.stopPropagation();
  }
});
stage.addEventListener('blur', () => {
  // focus gone into the list keeps the marker; gone anywhere else lets it go
  if (groupList.hidden) focus(null);
});
stage.addEventListener('dblclick', (event) => {
  const box = stage.getBoundingClientRect();
  const [x, y] = [event.clientX - box.left, event.clientY - box.top];
  // over a marker or a group the two clicks already did what a click does
  if ([...onScreen.values()].some((p) => p.front && Math.hypot(p.x - x, p.y - y) <= 16)) return;
  globe.zoomTo(globe.view().zoom * 2, { x, y });
});
zoomIn.addEventListener('click', () => zoomBy(1));
zoomOut.addEventListener('click', () => zoomBy(-1));
zoomReset.addEventListener('click', resetMap);

globe.onPick((id, x, y) => {
  if (!picker.hidden) showPicker(false);
  if (!groupList.hidden) closeList(false);
  const g = groupAt(id, x, y);
  if (!g) return;
  if (g.members.length > 1) act(g);
  else openMember(g.members[0].id, stage);
});
globe.onHover((id, x, y) => {
  const g = groupAt(id, x, y);
  if (!g) {
    if (tip.dataset.via !== 'key') tip.hidden = true;
    return;
  }
  const box = stage.getBoundingClientRect();
  showTip(g, { x: x - box.left, y: y - box.top }, 'pointer');
});

/** The live feed for the rings: every monitor, every layer, from the moment the data is in. */
function watch(): void {
  try {
    subscribeReports({}, (report) => {
      const heard = session.hear(report);
      if (!heard.relay && !heard.monitor) return;
      if (heard.relay && !still) {
        fresh.add(heard.relay);
        setTimeout(() => fresh.delete(heard.relay!), 1600);
      }
      stage.dataset.seen = String(session.relaysSeen);
      marksDirty = true;
    });
  } catch {
    // no live feed: no rings
  }
}

onColours(() => {
  if (!ready) return;
  if (plotted) paintPlot();
  else present({ focus: false });
});
chrome();
applyPause();

// ---- intents: kept until the data is in, then done in the order they came
const inbox: Command[] = [];
onOpen(NAME, ({ params }) => {
  const command = commandOf(params, PARAMS, now.mode);
  if (ready) obey(command);
  else inbox.push(command);
});

/** Do what another napplet asked. What can't be done changes nothing, and is said. */
function obey({ monitor, monitors: wanted, settings, ignored }: Command): void {
  const asked = monitor ? [monitor] : wanted;
  const here = asked.filter((p) => geoAll.has(p));
  const problems = asked.filter((p) => !geoAll.has(p)).map((p) => (monitors.some((m) => m.pubkey === p) ? `monitor ${displayName(p)} publishes no location, so it has no beacon` : `no announcement from monitor ${displayName(p)}`));
  if (ignored.length) problems.push(`not understood: ${ignored.join(', ')}`);
  // only what it changes: a setting left as it was is not the user's yet
  const next = Object.fromEntries(Object.entries(settings).filter(([key, value]) => now[key as keyof Settings] !== value));
  if (asked.length && !here.length) {
    // the mode and layer were to show monitors that can't be shown
    delete next.mode;
    delete next.layer;
  }
  bound.set(next);
  if (here.length) {
    const mode = now.mode;
    // one monitor joins those shown in many mode; a list replaces them
    selection = monitor && mode === 'many' ? { monitor, monitors: [...new Set([...ids(), monitor])] } : replace(selection, mode, here);
    saveSelection();
    if (layerNow() === 'monitor') present({ focus: true });
  }
  if (problems.length) notice(problems.join(' · '));
}

// ---- start
try {
  app.status('reading monitors…');
  monitors = (await loadMonitors()).items;
  geoAll = new Map(monitors.flatMap((m) => {
    const at = decodeGeohash(m.geohash);
    return at ? [[m.pubkey, at] as [string, LonLat]] : [];
  }));
  const view = await loadStored(VIEW);
  const stored = cleanSelection(await loadStored(SELECTION));
  // a host's reach layer brings its own places: it needs no monitor with one
  if (geoAll.size === 0 && layerNow() === 'monitor') app.status('no monitor publishes a location (g tag)');
  else {
    const located = monitors.filter((m) => geoAll.has(m.pubkey));
    const observed = located.length ? await loadObservations({ monitors: [...geoAll.keys()] }) : { items: [], incomplete: false };
    reports = reportsBy(observed.items);
    // a shell with no live feed serves an hours-old snapshot: active as of its newest event
    const active = await loadActivity(located, observed.items, referenceTime(located, observed.items));
    geo = new Map([...geoAll].filter(([pubkey]) => active.has(pubkey)));
    order = cycleOrder(geo);

    // the user's own selection, else what the shell starts it with, else the busiest monitor
    const known = (pubkeys: string[]) => pubkeys.filter((p) => geoAll.has(p));
    const mine: Selection = { monitor: known([stored.monitor])[0] ?? '', monitors: known(stored.monitors) };
    const given = known(pubkeysOf(now.monitors).pubkeys);
    if (mine.monitor) selection = enter(mine, now.mode);
    else selection = replace(mine, now.mode, given.length ? given : [pickDefault([...(geo.size ? geo : geoAll).keys()], reports)].filter(Boolean));
    ready = true;
    watch();
    const left = typeof view?.lon === 'number' && typeof view.lat === 'number' ? { lon: view.lon, lat: view.lat } : null;
    // only a globe the user left somewhere goes back there; otherwise it opens on the monitor
    const at = geoAll.get(selection.monitor);
    if (left) globe.setView(left);
    else if (at) globe.focus(at);
    if (layerNow() === 'monitor') present({ focus: false });
    else await showLayer(true);
    const silent = layerNow() === 'monitor' && observed.incomplete && ids().every((id) => !reports.get(id)?.length);
    if (silent) app.status('some monitor data did not arrive');
    else if (!nothingPlotted()) app.status('');
    for (const command of inbox.splice(0)) obey(command);
  }
} catch (error) {
  app.status(error instanceof NoOutbox ? error.message : `Could not read monitor data: ${String(error)}`, 'error');
}
// no monitors to show: what was asked of the settings still holds
for (const { settings } of inbox.splice(0)) bound.set(settings);
app.ready();
