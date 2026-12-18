// DEPRECATED: monitor-globe does this with `projection: flat` and the same settings (its README).
//
// Monitor map: the flat sibling of monitor-globe. Every active NIP-66 monitor that publishes a
// geohash is a cell on an equirectangular world map; the selected monitor's 30166 reports ping out
// in straight pixel runs and land where it places each relay. Click a monitor to select it, click a
// relay cell to open it (NAP-INTENT `napplet:relay/open?url=…`, when the shell gives intent).
//
// Same data path as every nostr.watch napplet: NAP-OUTBOX reads of kinds 10166/30166 with the
// nostr.watch NIP-66 relays as hints (kit/data.ts); kit/activity.ts decides which monitors are live.
// Reduced motion: no pings, the selected monitor's reports are drawn as still cells.
//
// Settings (NAP-CONFIG, kit/config.ts), all defaulting to the map above:
//   layer    `monitor` (one monitor's reports, pinging), `relays` (every placed relay in its own
//            colour, every active monitor as a square, the whole world at 2:1, nothing animated) or
//            `relay` (one relay, set by `relay`, in its colour and the monitors that reported it, fitted),
//            `monitors` (every monitor that publishes a location, no relays, the whole world at 2:1) or
//            `reach` (the relays the `monitors` reported, in their colours, and those monitors, fitted)
//   relay    the relay url the `relay` layer shows
//   monitors the monitors the host knows reported that relay (hex pubkeys, comma-separated), plotted too;
//            for `monitors`, the ones to plot (empty: all); for `reach`, the monitors whose relays it shows
//   places   for `reach`, the relays and monitors the host's own snapshot places (src/model.ts › hostPlaces):
//            when given they are what the map plots, so it shows what the host page says; with no
//            `monitors`, the map is just those relays, fitted (an operator's relays)
//   marker   the monitor cells' colour on the relays-style layers (#rrggbb; empty: the accent), so a host
//            draws them in its own monitor colour
//   tint     each relay in its own colour (true, the default), or every relay in the accent (a host whose
//            visitor turned per-relay colours off)
//   toolbar  the pause button and the selected-monitor chip
//   legend   the key in the corner (a shell that draws its own turns it off)
//   texture  the faint scanlines
// A snapshot shell (no live feed) is judged as of its newest event (kit/activity.ts › referenceTime).

import { boot } from '../kit/app.ts';
import { loadMonitors, loadObservations, NoOutbox, subscribeReports } from '../kit/data.ts';
import { loadActivity, referenceTime } from '../kit/activity.ts';
import { readConfig } from '../kit/config.ts';
import { relayColour } from '../kit/tint.ts';
import { h } from '../kit/dom.ts';
import { has } from '../kit/domains.ts';
import { who } from '../kit/identity.ts';
import { decodeGeohash, WORLD_LINES, type LonLat } from '../kit/geo.ts';
import { shortUrl, type Monitor, type Observation } from '../kit/nip66.ts';
import { loadPrefs, savePrefs } from '../kit/prefs.ts';
import { spacer } from '../kit/toolbar.ts';
import { intentOpen } from '@napplet/sdk';
import { onOpen } from '../kit/links.ts';
import { fitExtent, hostMonitors, hostPlaces, latestBy, pingDuration, project, relayPoints, sameRelay, TRIMMED, viewport, WORLD, type Extent, type RelayPoint, type View } from './src/model.ts';
import './styles.css';

const SELECTION = 'monitor-map:selection';
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const SETTINGS = {
  type: 'object' as const,
  additionalProperties: false as const,
  properties: {
    layer: { type: 'string', title: 'what the map shows', enum: ['monitor', 'relays', 'relay', 'monitors', 'reach'], enumDescriptions: ['one monitor and the relays it reports, pinging', 'every placed relay in its own colour, and every monitor', 'one relay in its colour and the monitors that reported it, fitted to them', 'every monitor that publishes a location, on the whole world', 'the relays some monitors reported, in their colours, and those monitors, fitted to them'], default: 'monitor' },
    relay: { type: 'string', title: 'the relay the relay layer shows (a ws or wss url)', default: '' },
    monitors: { type: 'string', title: 'monitors (comma-separated hex pubkeys): for the relay layer, the ones the host knows reported it; for the monitors layer, the ones to plot (empty: all); for the reach layer, the ones whose relays it shows', default: '' },
    places: { type: 'string', title: 'for the reach layer, the places the host knows (space-separated lat,lon,o|s|x,url for relays and lat,lon,m,pubkey for monitors); empty: the napplet\'s own reports', default: '' },
    marker: { type: 'string', title: 'the monitor cells colour on the relays, relay, monitors and reach layers (#rrggbb; empty: the accent)', default: '' },
    tint: { type: 'boolean', title: 'each relay in its own colour (off: every relay in the accent)', default: true },
    toolbar: { type: 'boolean', title: 'show the toolbar', default: true },
    legend: { type: 'boolean', title: 'show the legend', default: true },
    texture: { type: 'boolean', title: 'scanlines', default: true },
  },
};
const settings = await readConfig<{ layer: 'monitor' | 'relays' | 'relay' | 'monitors' | 'reach'; relay: string; monitors: string; places: string; marker: string; tint: boolean; toolbar: boolean; legend: boolean; texture: boolean }>(SETTINGS);
const focus = settings.layer === 'relay' && /^wss?:\/\/[^\s]{1,500}$/i.test(settings.relay) ? settings.relay : '';
// the reach layer: the relays these monitors reported (the nostr.watch monitor page's coverage map)
const reach = settings.layer === 'reach' ? hostMonitors(settings.monitors) : [];
const given = settings.layer === 'reach' ? hostPlaces(settings.places) : null;
// a reach map plots some monitors' relays, or (no monitors) just the host's places: an operator's relays
const reaching = reach.length > 0 || !!given?.relays.length;
// the monitors layer: located monitors only (the nostr.watch monitors page's map view)
const monitorsOnly = settings.layer === 'monitors';
// the relay and reach layers are the relays layer drawn for some relays and monitors, in a box fitted to them
const fitted = !!focus || reaching;
const relaysLayer = settings.layer === 'relays' || fitted || monitorsOnly;
let extent: Extent = relaysLayer && !fitted ? WORLD : TRIMMED;

const app = await boot({ toolbar: settings.toolbar });
app.root.classList.add('mm');
app.root.dataset.layer = focus ? 'relay' : reaching ? 'reach' : monitorsOnly ? 'monitors' : relaysLayer ? 'relays' : 'monitor';
if (!settings.texture) app.root.classList.add('flat');
const pause = h('button', { class: 'btn pri', type: 'button', 'aria-pressed': 'false', title: 'Pause', 'aria-label': 'Pause' }, '❚❚');
const chosen = h('span', { class: 'chip', 'data-testid': 'selected' }, '…');
const hint = h('span', { class: 'count hide-compact' });
app.toolbar.append(pause, chosen, spacer(), hint);

const stage = h('div', { class: 'mm-stage' });
const canvas = h('canvas', { class: 'mm-canvas', 'data-testid': 'map', role: 'img', 'aria-label': 'map of NIP-66 monitors and the relays they report' }) as HTMLCanvasElement;
const tip = h('div', { class: 'mm-tip', hidden: true });
const legend = relaysLayer
  ? h('div', { class: 'mm-legend' }, h('span', {}, h('i', { class: 'k online' }), 'online'), h('span', {}, h('i', { class: 'k stale' }), 'stale'), h('span', {}, h('i', { class: 'k offline' }), 'offline'), h('span', {}, h('i', { class: 'k mon' }), 'monitor'))
  : h('div', { class: 'mm-legend' }, h('span', {}, h('i', { class: 'k mon' }), 'monitor'), h('span', {}, h('i', { class: 'k sel' }), 'selected'), h('span', {}, h('i', { class: 'k rel' }), 'relay it reports'));
stage.append(canvas, tip);
if (settings.legend) stage.append(legend);
if (relaysLayer) canvas.setAttribute('aria-label', focus ? `map of ${shortUrl(focus)} and the monitors that reported it` : reaching ? (reach.length ? 'map of the relays this monitor reached' : 'map of these relays') : monitorsOnly ? 'map of the NIP-66 monitors that publish a location' : 'map of every relay a NIP-66 monitor places, and the monitors');
app.body.prepend(stage);
const ctx = canvas.getContext('2d')!;

let view: View = viewport(1, 1, extent);
let dpr = 1;
let monitors: Monitor[] = [];
let geo = new Map<string, LonLat>();
let reports = new Map<string, Observation[]>();
let points: (RelayPoint & { at: LonLat; colour: string })[] = [];
let selected = '';
let paused = false;
interface Ping { from: LonLat; to: LonLat; url: string; t0: number; dur: number }
const pings: Ping[] = [];
const landed = new Map<string, number>(); // url → time it landed (for the 3-step cell flash)
let queue: Observation[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
let stopLive: (() => void) | undefined;
let hover: { kind: 'monitor' | 'relay'; id: string } | null = null;

const css = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

function resize(): void {
  const r = stage.getBoundingClientRect();
  dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  canvas.width = Math.max(1, Math.round(r.width * dpr));
  canvas.height = Math.max(1, Math.round(r.height * dpr));
  view = viewport(r.width, r.height, extent);
  draw(performance.now());
}
new ResizeObserver(resize).observe(stage);

function cell(x: number, y: number, s: number): void {
  ctx.fillRect(Math.round(x - s / 2), Math.round(y - s / 2), s, s);
}

const scheme = (): 'dark' | 'light' => (document.documentElement.dataset.scheme === 'light' ? 'light' : 'dark');
const tinted = (p: RelayPoint) => (settings.tint === false ? css('--primary', '#39ff88') : relayColour(p.url, scheme()));

/** The relays layer: graticule, coastlines, every placed relay in its colour (offline faint), the monitors on top. */
function drawRelays(): void {
  const primary = css('--primary', '#39ff88'), rule = css('--rule', 'rgba(201,245,217,.07)');
  const live = /^#[0-9a-f]{6}$/i.test(settings.marker) ? settings.marker : css('--accent', '#3ee8ff');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, view.w, view.h);
  const k = view.mw / 360;
  ctx.lineWidth = 0.5; ctx.strokeStyle = rule; ctx.beginPath();
  // across the whole world, as the site's SVG maps draw them (a fitted box shows them past its own edges)
  const [wx0, wy0] = project(view, [-180, 90], false), [wx1, wy1] = project(view, [180, -90], false);
  for (let lon = -150; lon <= 150; lon += 30) { const [x] = project(view, [lon, 0]); ctx.moveTo(x, wy0); ctx.lineTo(x, wy1) }
  for (let lat = -60; lat <= 60; lat += 30) { const [, y] = project(view, [0, lat], false); ctx.moveTo(wx0, y); ctx.lineTo(wx1, y) }
  ctx.stroke();
  ctx.strokeStyle = primary; ctx.globalAlpha = 0.32; ctx.beginPath();
  for (const line of WORLD_LINES) {
    let prev: number | null = null;
    line.forEach(([lon, lat], i) => {
      // unclamped: a fitted box cuts the coast off at its edges rather than drawing it along them
      const [x, y] = project(view, [lon, lat], false);
      if (i === 0 || (prev !== null && Math.abs(lon - prev) > 180)) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      prev = lon;
    });
  }
  ctx.stroke(); ctx.globalAlpha = 1;
  // the fitted relay map draws its cells a little larger, and never under 0.9° (monitors 1.4°) of the box it is
  // zoomed to (mockups js/charts.js › map, fit)
  const deg = view.mw / (view.right - view.left);
  const d = fitted ? Math.max(0.9 * deg, 1.8 * k * 1.6) : 1.8 * k, dm = fitted ? Math.max(1.4 * deg, 3.2 * k * 1.4) : 3.2 * k;
  for (const p of points) {
    const [x, y] = project(view, p.at);
    ctx.fillStyle = p.colour; ctx.globalAlpha = p.state === 'offline' ? 0.35 : 1;
    ctx.fillRect(x - d / 2, y - d / 2, d, d);
    if (hover?.kind === 'relay' && hover.id === p.url) { ctx.globalAlpha = 1; ctx.strokeStyle = p.colour; ctx.lineWidth = 1; ctx.strokeRect(x - d / 2 - 2.5, y - d / 2 - 2.5, d + 5, d + 5) }
  }
  ctx.globalAlpha = 1; ctx.fillStyle = live;
  for (const [pk, at] of geo) {
    const [x, y] = project(view, at);
    ctx.fillRect(x - dm / 2, y - dm / 2, dm, dm);
    if (hover?.kind === 'monitor' && hover.id === pk) { ctx.strokeStyle = live; ctx.lineWidth = 1; ctx.globalAlpha = 0.6; ctx.strokeRect(x - dm / 2 - 3.5, y - dm / 2 - 3.5, dm + 7, dm + 7); ctx.globalAlpha = 1 }
  }
}

function draw(now: number): void {
  if (relaysLayer) return drawRelays();
  const fg = css('--fg', '#c9f5d9'), primary = css('--primary', '#39ff88'), live = css('--accent', '#3ee8ff'), warn = css('--warn', '#ffb000'), rule = css('--rule', 'rgba(201,245,217,.07)');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, view.w, view.h);
  // graticule every 30°
  ctx.strokeStyle = rule; ctx.lineWidth = 1; ctx.beginPath();
  for (let lon = -150; lon <= 150; lon += 30) { const [x] = project(view, [lon, 0]); ctx.moveTo(Math.round(x) + 0.5, view.y0); ctx.lineTo(Math.round(x) + 0.5, view.y0 + view.mh) }
  for (let lat = -30; lat <= 60; lat += 30) { const [, y] = project(view, [0, lat]); ctx.moveTo(view.x0, Math.round(y) + 0.5); ctx.lineTo(view.x0 + view.mw, Math.round(y) + 0.5) }
  ctx.stroke();
  // coastlines
  ctx.strokeStyle = primary; ctx.globalAlpha = 0.32; ctx.lineWidth = 0.8; ctx.beginPath();
  for (const line of WORLD_LINES) {
    let prev: number | null = null;
    let pen = false;
    line.forEach(([lon, lat]) => {
      if (lat < view.bottom || lat > view.top) { pen = false; return } // Antarctica and the far north are off the map
      const [x, y] = project(view, [lon, lat]);
      if (!pen || (prev !== null && Math.abs(lon - prev) > 180)) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      pen = true; prev = lon;
    });
  }
  ctx.stroke(); ctx.globalAlpha = 1;
  // the selected monitor's relays
  const mine = (reports.get(selected) ?? []).filter((o) => o.geohash);
  const still = reduced() || paused;
  for (const o of mine) {
    const at = decodeGeohash(o.geohash); if (!at) continue;
    const [x, y] = project(view, at);
    const t = landed.get(o.url);
    const age = t === undefined ? Infinity : now - t;
    const step = age < 360 ? 0 : age < 720 ? 1 : age < 1080 ? 2 : 3; // 3-step decay, cells only
    ctx.fillStyle = step < 3 ? warn : fg;
    ctx.globalAlpha = step < 3 ? [1, 0.75, 0.5][step] : still ? 0.7 : 0.45;
    cell(x, y, step < 3 ? 4 : 3);
    if (hover?.kind === 'relay' && hover.id === o.url) { ctx.globalAlpha = 1; ctx.strokeStyle = fg; ctx.strokeRect(Math.round(x) - 4.5, Math.round(y) - 4.5, 9, 9) }
  }
  ctx.globalAlpha = 1;
  // pings: a straight pixel run from the monitor that grows to the relay
  const from = geo.get(selected);
  if (from && !still) {
    for (let i = pings.length - 1; i >= 0; i--) {
      const p = pings[i]; const k = Math.min(1, (now - p.t0) / p.dur);
      const [x0, y0] = project(view, p.from), [x1, y1] = project(view, p.to);
      const n = Math.max(2, Math.round(Math.hypot(x1 - x0, y1 - y0) / 6));
      ctx.fillStyle = warn;
      for (let j = 0; j <= n * k; j++) { const u = j / n; ctx.globalAlpha = 0.25 + 0.6 * (u / Math.max(k, 0.001)); cell(x0 + (x1 - x0) * u, y0 + (y1 - y0) * u, 2) }
      ctx.globalAlpha = 1;
      if (k >= 1) { landed.set(p.url, now); pings.splice(i, 1) }
    }
  } else if (from && reduced()) {
    // still: one faint run per placed report
    ctx.strokeStyle = warn; ctx.globalAlpha = 0.18; ctx.beginPath();
    const [x0, y0] = project(view, from);
    for (const o of mine) { const at = decodeGeohash(o.geohash); if (!at) continue; const [x1, y1] = project(view, at); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1) }
    ctx.stroke(); ctx.globalAlpha = 1;
  }
  // monitors
  for (const [pk, at] of geo) {
    const [x, y] = project(view, at);
    const sel = pk === selected;
    ctx.fillStyle = live; ctx.globalAlpha = sel ? 1 : 0.85;
    cell(x, y, sel ? 6 : 4);
    if (sel || (hover?.kind === 'monitor' && hover.id === pk)) { ctx.strokeStyle = live; ctx.globalAlpha = sel ? 0.7 : 0.5; ctx.strokeRect(Math.round(x) - 6.5, Math.round(y) - 6.5, 13, 13) }
  }
  ctx.globalAlpha = 1;
}

let raf = 0;
function loop(now: number): void {
  draw(now);
  raf = pings.length || [...landed.values()].some((t) => now - t < 1100) ? requestAnimationFrame(loop) : 0;
}
const kick = () => { if (!raf) raf = requestAnimationFrame(loop) };

function volley(): void {
  clearTimeout(timer);
  if (paused || reduced() || !selected) return;
  const from = geo.get(selected);
  const mine = (reports.get(selected) ?? []).filter((o) => o.geohash);
  if (!from || !mine.length) return;
  if (!queue.length) queue = [...mine];
  const next = queue.shift()!;
  const to = decodeGeohash(next.geohash);
  if (to) { pings.push({ from, to, url: next.url, t0: performance.now(), dur: pingDuration(next) }); kick() }
  timer = setTimeout(volley, queue.length ? Math.max(90, Math.min(600, 4000 / mine.length)) : 2200);
}

function select(pubkey: string, remember = true): void {
  if (!pubkey || !geo.has(pubkey)) return;
  selected = pubkey;
  if (remember) savePrefs(SELECTION, { monitor: pubkey }, 0);
  const m = monitors.find((x) => x.pubkey === pubkey);
  chosen.replaceChildren('◎ ', who(pubkey), m?.country ? ` ${m.country}` : '');
  chosen.dataset.monitor = pubkey;
  pings.length = 0; landed.clear(); queue = [];
  const n = (reports.get(pubkey) ?? []).filter((o) => o.geohash).length;
  hint.textContent = `${geo.size} active monitors · ${n} placed reports`;
  draw(performance.now());
  volley();
  stopLive?.();
  try {
    stopLive = subscribeReports({ monitors: [pubkey] }, (report) => {
      const o = report.observation;
      if (!o || o.monitor !== selected) return;
      reports.set(selected, [o, ...(reports.get(selected) ?? []).filter((x) => x.url !== o.url)]);
      const from = geo.get(selected), to = decodeGeohash(o.geohash);
      if (from && to && !paused && !reduced()) { pings.push({ from, to, url: o.url, t0: performance.now(), dur: pingDuration(o) }); kick() }
    });
  } catch { stopLive = undefined }
}

function hit(ev: MouseEvent): typeof hover {
  const r = canvas.getBoundingClientRect(), mx = ev.clientX - r.left, my = ev.clientY - r.top;
  let best: typeof hover = null, bd = 9;
  for (const [pk, at] of geo) { const [x, y] = project(view, at); const d = Math.hypot(x - mx, y - my); if (d < bd) { bd = d; best = { kind: 'monitor', id: pk } } }
  if (best) return best;
  bd = 6;
  if (relaysLayer) {
    for (const p of points) { const [x, y] = project(view, p.at); const d = Math.hypot(x - mx, y - my); if (d < bd) { bd = d; best = { kind: 'relay', id: p.url } } }
    return best;
  }
  for (const o of reports.get(selected) ?? []) { const at = decodeGeohash(o.geohash); if (!at) continue; const [x, y] = project(view, at); const d = Math.hypot(x - mx, y - my); if (d < bd) { bd = d; best = { kind: 'relay', id: o.url } } }
  return best;
}
canvas.addEventListener('mousemove', (ev) => {
  hover = hit(ev);
  canvas.style.cursor = hover ? 'pointer' : 'default';
  if (hover) {
    const r = canvas.getBoundingClientRect();
    tip.textContent = hover.kind === 'monitor' ? `monitor ${monitors.find((m) => m.pubkey === hover!.id)?.city ?? ''}`.trim() : shortUrl(hover.id);
    if (hover.kind === 'monitor') tip.replaceChildren(who(hover.id));
    tip.style.left = `${Math.min(ev.clientX - r.left + 12, r.width - 160)}px`;
    tip.style.top = `${ev.clientY - r.top + 12}px`;
    tip.hidden = false;
  } else tip.hidden = true;
  draw(performance.now());
});
canvas.addEventListener('mouseleave', () => { hover = null; tip.hidden = true; draw(performance.now()) });
canvas.addEventListener('click', (ev) => {
  const t = hit(ev);
  if (t?.kind === 'monitor' && !relaysLayer) select(t.id);
  else if (t?.kind === 'relay' && has('intent')) void intentOpen(`napplet:relay/open?url=${encodeURIComponent(t.id)}`, { behavior: { focus: true, reuse: true } });
});
pause.addEventListener('click', () => {
  paused = !paused;
  pause.textContent = paused ? '▶' : '❚❚';
  pause.setAttribute('aria-pressed', String(paused));
  pause.title = paused ? 'Resume' : 'Pause';
  pause.setAttribute('aria-label', pause.title);
  if (!paused) volley(); else { pings.length = 0; draw(performance.now()) }
});

// napplet:monitor-map/open?monitor=<hex>: select that monitor (queued until the data is in).
let pending: string | null = null;
onOpen('monitor-map', ({ params }) => {
  const want = (params.monitor ?? '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(want) || relaysLayer) return;
  if (geo.size === 0) pending = want;
  else if (geo.has(want)) select(want);
  else app.status('that monitor publishes no location, so it is not on the map');
});

try {
  app.status('reading monitors…');
  monitors = (await loadMonitors()).items;
  const all = new Map(monitors.flatMap((m) => { const at = decodeGeohash(m.geohash); return at ? [[m.pubkey, at] as [string, LonLat]] : [] }));
  if (!all.size && (!relaysLayer || monitorsOnly)) app.status('no monitor publishes a location (g tag)');
  else {
    // the monitor layer needs only the geo monitors' reports; the relays layer places every relay
    // a reach map with the host's places reads no reports: the host's snapshot is the source
    const observed: Awaited<ReturnType<typeof loadObservations>> = given?.relays.length ? { items: [], incomplete: false } : await loadObservations(reach.length ? { monitors: reach } : relaysLayer ? {} : { monitors: [...all.keys()] });
    reports = latestBy(observed.items);
    const placed = monitors.filter((m) => all.has(m.pubkey));
    const at = referenceTime(placed, observed.items);
    const active = await loadActivity(placed, observed.items, at);
    geo = new Map([...all].filter(([pk]) => active.has(pk)));
    if (focus) {
      // one relay: its newest placed report, and every located monitor that reported it (active or not)
      const mine = observed.items.filter((o) => sameRelay(o.url, focus));
      // the reports the napplet can read, plus the monitors the host says reported it (its snapshot may hold more)
      const by = new Set([...mine.map((o) => o.monitor), ...hostMonitors(settings.monitors)]);
      geo = new Map([...all].filter(([pk]) => by.has(pk)));
      points = relayPoints(mine, at).slice(0, 1).flatMap((p) => { const ll = decodeGeohash(p.geohash); return ll ? [{ ...p, url: focus, at: ll, colour: tinted({ ...p, url: focus }) }] : [] });
      extent = fitExtent([...points.map((p) => p.at), ...geo.values()]);
    }
    if (reaching) {
      // the relays these monitors placed, each once at its newest report, and the located monitors themselves
      const by = new Set(reach);
      geo = new Map([...all].filter(([pk]) => by.has(pk)));
      if (given?.relays.length) {
        // the host's snapshot: its relays, and its monitors' places over the napplet's own
        for (const [pk, ll] of given.monitors) if (by.has(pk)) geo.set(pk, ll);
        points = given.relays.map((p) => ({ url: p.url, geohash: '', state: p.state, at: p.at, colour: tinted({ url: p.url, geohash: '', state: p.state }) }));
      } else
      points = relayPoints(observed.items.filter((o) => by.has(o.monitor)), at).flatMap((p) => { const ll = decodeGeohash(p.geohash); return ll ? [{ ...p, at: ll, colour: tinted(p) }] : [] });
      extent = fitExtent([...points.map((p) => p.at), ...geo.values()]);
    }
    if (monitorsOnly) {
      // every located monitor, active or not (the host's list when it gives one)
      const only = new Set(hostMonitors(settings.monitors));
      geo = new Map([...all].filter(([pk]) => !only.size || only.has(pk)));
    }
    if (relaysLayer) {
      if (!focus && !reaching && !monitorsOnly) points = relayPoints(observed.items, at).flatMap((p) => { const ll = decodeGeohash(p.geohash); return ll ? [{ ...p, at: ll, colour: tinted(p) }] : [] });
      canvas.dataset.relays = String(points.length);
      canvas.dataset.monitors = String(geo.size);
      // the relay colours follow the scheme (light text on dark, dark on light)
      new MutationObserver(() => { points = points.map((p) => ({ ...p, colour: tinted(p) })); draw(performance.now()) }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-scheme'] });
      resize();
      app.status(monitorsOnly ? (geo.size ? '' : 'no monitor publishes a location (g tag)') : points.length ? '' : focus ? 'no monitor places this relay (g tag)' : reaching ? 'this monitor places no relay (g tag)' : 'no monitor places a relay (g tag)');
    } else {
      const stored = (await loadPrefs(SELECTION, { monitor: '' })).monitor;
      const first = stored && geo.has(stored) ? stored : [...geo.keys()].sort((a, b) => (reports.get(b)?.length ?? 0) - (reports.get(a)?.length ?? 0))[0];
      resize();
      select(pending && geo.has(pending) ? pending : first, pending ? true : false);
      pending = null;
      app.status(geo.size ? '' : 'no monitor with a location has reported recently');
    }
  }
} catch (error) {
  app.status(error instanceof NoOutbox ? error.message : `Could not read monitor data: ${String(error)}`, 'error');
}
app.ready();
