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
import { h } from '../kit/dom.ts';
import { displayName, npubOf, who } from '../kit/identity.ts';
import { indexerEditor, startIndexers } from '../kit/indexers.ts';
import { decodeGeohash, type LonLat } from '../kit/geo.ts';
import { createGlobe } from '../kit/globe/index.ts';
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
const stage = h('div', { class: 'globe-stage', 'data-testid': 'stage' });
const listHead = h('div', { class: 'side-head' }, h('span', { 'data-testid': 'reports-count' }, 'reports'), h('span', { class: 'r' }, 'open'), h('span', { class: 'r' }, 'cc'));
const list = h('div', { class: 'side-rows', 'data-testid': 'reports' });
const side = h('aside', { class: 'side hide-compact', 'aria-label': 'Reports', 'data-testid': 'relays-list' }, listHead, list);
const panel = h('div', { class: 'overlay mg-panel', hidden: true }, bound.panel, indexerEditor(indexers));
const picker = h('div', { class: 'overlay mg-picker', id: 'mg-picker', role: 'group', 'aria-label': 'Monitors', 'data-testid': 'picker', hidden: true });
const legend = h('div', { class: 'mg-legend', 'data-testid': 'legend' });
const tip = h('div', { class: 'mg-tip', 'data-testid': 'tip', hidden: true });
const wrap = h('div', { class: 'mg-wrap' }, h('div', { class: 'mg-globe' }, stage, legend, panel, picker, tip), side);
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
  legend.replaceChildren(...(reporting ? [['mon', 'monitor'], ['sel', 'selected'], ['rel', 'its report lands']] : [['online', 'online'], ['stale', 'stale'], ['offline', 'offline'], ['mon', 'monitor']]).map(([kind, text]) => h('span', {}, h('i', { class: `k ${kind}` }), text)));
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
const applyPause = () => globe.setPaused(now.paused || !!plotted?.fit);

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
  if (plotted.fit) globe.setView({ ...plotted.fit, whole: true });
  else if (fitted) globe.setView({ zoom: now.zoom });
  const { relays, monitors: near, empty } = plotted;
  stage.dataset.relays = String(relays.length);
  stage.dataset.monitors = String(near.size);
  hint.textContent = [relays.length || ask.layer !== 'monitors' ? counted(relays.length, 'relay') : '', counted(near.size, 'monitor')].filter(Boolean).join(' · ');
  hint.title = hint.textContent;
  if (nothingPlotted()) app.status(empty);
  else if (!start) app.status('');
}

function paintPlot(): void {
  if (!plotted) return;
  const marker = /^#[0-9a-f]{6}$/i.test(now.marker) ? now.marker : undefined;
  globe.setPoints(plotted.relays.map((r) => ({ id: r.url, at: r.at, color: now.tint ? relayHex(r.url, scheme()) : 'primary', exact: true, alpha: { online: 1, stale: 0.65, offline: 0.35 }[r.state], size: now.pointSize * (plotted!.fit ? 1.8 : 1) })));
  globe.setBeacons([...plotted.monitors].map(([id, at]) => ({ id, at, color: marker })));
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
globe.onPick((id) => {
  if (!picker.hidden) showPicker(false);
  if (!id) return;
  if (/^wss?:/i.test(id)) void openNapplet(NAME, 'relay', { url: id }, stage);
  else if (layerNow() === 'monitor') tapMonitor(id);
});
globe.onHover((id, x, y) => {
  tip.hidden = !id;
  if (!id) return;
  if (tip.dataset.for !== id) {
    tip.dataset.for = id;
    tip.replaceChildren(/^wss?:/i.test(id) ? shortUrl(id) : who(id));
  }
  const box = stage.getBoundingClientRect();
  tip.style.left = `${Math.max(0, Math.min(x - box.left + 12, box.width - tip.offsetWidth - 4))}px`;
  tip.style.top = `${Math.max(0, Math.min(y - box.top + 14, box.height - tip.offsetHeight - 4))}px`;
});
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
