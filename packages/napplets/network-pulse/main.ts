// network-pulse: the hub. KPI tiles over the NIP-66 network (relays by
// network, online, monitors, median RTT, NIP-11 coverage, top host), the
// report rate per minute from the live 30166/1066 stream, and links to every
// nostr.watch napplet. At the tiny tier: online relays and the sparkline.

import { boot } from '../kit/app.ts';
import { loadDeltas, loadMonitors, loadObservations, NoOutbox, subscribeReports } from '../kit/data.ts';
import { foldRelays, type Monitor, type Observation } from '../kit/nip66.ts';
import { sparkline, tile } from '../kit/charts.ts';
import { networkPicker, spacer } from '../kit/toolbar.ts';
import { link, onOpen } from '../kit/links.ts';
import { REGISTRY, type NappletName } from '../kit/registry.ts';
import { loadPrefs, savePrefs } from '../kit/prefs.ts';
import { fmt, h, pct } from '../kit/dom.ts';
import { monitorsOn, onNetwork, perMinute, pulse } from './src/pulse.ts';
import './src/styles.css';

const SELF: NappletName = 'network-pulse';
const MINUTES = 48;
const now = () => Math.floor(Date.now() / 1000);

const app = await boot();
const prefs = await loadPrefs('network-pulse', { network: '' });

// toolbar: network picker, live line
const picker = networkPicker(prefs.network, (network) => setNetwork(network));
const liveDot = h('span', { class: 'dot stale' });
const liveText = h('span', { class: 'muted live', 'data-testid': 'live' }, 'connecting…');
const liveAgo = h('span', { class: 'muted hide-compact' });
app.toolbar.append(h('span', { class: 'hide-tiny' }, picker.el), spacer(), h('span', { class: 'nowrap' }, liveDot, liveText, liveAgo));

// body: tiles, rate, links (regular and up); one number + sparkline (tiny)
const tiles = h('div', { class: 'tiles', 'data-testid': 'tiles' });
const rateNow = h('span', { class: 'pri', 'data-testid': 'rate' });
const rateBox = h('div', { class: 'spark' });
const rate = h('div', { class: 'tile rate' }, h('div', { class: 'k' }, 'reports / min ', h('span', { class: 'muted hide-compact' }, '(live 30166 + 1066) '), rateNow), rateBox);
const linkRow = h('div', { class: 'links', 'data-testid': 'links' });
const links = h('div', { class: 'tile' }, h('div', { class: 'k' }, 'open'), linkRow);
const full = h('div', { class: 'pulse' }, tiles, rate, links);
const tinyValue = h('div', { class: 'v', 'data-testid': 'tiny-online' });
const tinySpark = h('div', { class: 'spark' });
const tinyLink = h('div', { class: 's' });
const tiny = h('div', { class: 'tiny tile' }, h('div', { class: 'k' }, 'online relays'), tinyValue, tinySpark, tinyLink);
app.body.prepend(full, tiny);

let network = prefs.network;
let observations: Observation[] = [];
let monitors: Monitor[] = [];
const reportTimes: number[] = [];
let lastReport: number | null = null;
let loaded = false;

function setNetwork(next: string): void {
  network = next;
  picker.set(next);
  savePrefs('network-pulse', { network });
  paint();
}

function paintLinks(): void {
  const targets = REGISTRY[SELF].links;
  linkRow.replaceChildren(
    ...targets.map((to) => link(SELF, to, REGISTRY[to].params.includes('network') ? { network } : {}, to)),
  );
  tinyLink.replaceChildren(link(SELF, 'relay-list', { network }, 'relay-list'));
}

function paintRate(): void {
  const t = now();
  // complete minutes only (the current one is still filling), from the first minute with reports
  const series = perMinute(reportTimes, t - 60, MINUTES);
  const first = series.findIndex((v) => v > 0);
  const shown = first < 0 ? series : series.slice(Math.min(first, MINUTES - 12));
  // the mean of the last ten minutes: one quiet minute shouldn't read as zero
  const recent = series.slice(-10);
  rateNow.textContent = reportTimes.length ? `${(recent.reduce((a, b) => a + b, 0) / recent.length).toFixed(1)}/min, 10m mean` : '';
  const peak = Math.max(0, ...shown);
  rateBox.replaceChildren(sparkline(shown, { height: 40 }), h('span', { class: 'ax peak' }, `peak ${peak}`), h('span', { class: 'ax from' }, `${shown.length}m ago`), h('span', { class: 'ax now' }, 'now'));
  tinySpark.replaceChildren(sparkline(shown.slice(-30), { height: 40 }));
}

function paint(): void {
  if (!loaded) return;
  const relays = onNetwork(foldRelays(observations), network);
  const p = pulse(relays, monitorsOn(monitors, network));
  const ms = (v: number | null) => (v === null ? '—' : String(v));
  tiles.replaceChildren(
    tile('relays seen', fmt(p.relays), p.byNetwork.map(([k, v]) => `${k} ${v}`).join(' · ') || 'none', 'relays'),
    tile('online now', fmt(p.online), `${pct(p.online, p.relays)} answered open`, 'online'),
    tile('monitors', fmt(p.monitors), `${p.geoMonitors} publish geo`, 'monitors'),
    unit(tile('median open', ms(p.open), `read ${ms(p.read)}ms`, 'median'), p.open),
    tile('nip-11 served', pct(p.nip11, p.relays), `${p.software} software`, 'nip11'),
    hostTile(p.topHost),
  );
  tinyValue.replaceChildren(fmt(p.online), h('span', { class: 's' }, ` / ${fmt(p.relays)}`));
  paintLinks();
}

function unit(el: HTMLElement, value: number | null): HTMLElement {
  if (value !== null) el.querySelector('.v')?.append(h('small', {}, 'ms'));
  return el;
}

function hostTile(host: { key: string; share: number } | null): HTMLElement {
  const el = tile('top host', host?.key ?? '—', host ? `${Math.round(host.share * 100)}% of relays` : 'no host data', 'host');
  el.querySelector('.v')?.classList.add('name');
  el.querySelector('.v')?.setAttribute('title', host?.key ?? '');
  return el;
}

// the clock: "live · 6s ago" every second, the sparkline every minute (setTimeout, not setInterval)
let lastMinute = Math.floor(now() / 60);
function tick(): void {
  const t = now();
  if (lastReport !== null) {
    liveAgo.textContent = ` · ${Math.max(0, t - lastReport)}s ago`;
  }
  if (Math.floor(t / 60) !== lastMinute) {
    lastMinute = Math.floor(t / 60);
    paintRate();
  }
  setTimeout(tick, 1000);
}

// live 30166 folds into the tiles, at most every 2s
let repaint: ReturnType<typeof setTimeout> | null = null;
function schedulePaint(): void {
  if (repaint) return;
  repaint = setTimeout(() => {
    repaint = null;
    paint();
    paintRate();
  }, 2000);
}

onOpen(SELF, ({ params }) => {
  if (params.network !== undefined) setNetwork(['clearnet', 'tor', 'i2p'].includes(params.network) ? params.network : '');
});

paintLinks();
paintRate();
try {
  const since = now() - MINUTES * 60;
  const [obs, mons, deltas] = await Promise.all([
    loadObservations(),
    loadMonitors(),
    loadDeltas({ since }).catch(() => ({ items: [], incomplete: true })),
  ]);
  observations = obs.items;
  monitors = mons.items;
  for (const o of observations) if (o.seen >= since) reportTimes.push(o.seen);
  for (const d of deltas.items) reportTimes.push(d.seen);
  lastReport = reportTimes.length ? Math.max(...reportTimes) : null;
  loaded = true;
  paint();
  paintRate();
  app.status(observations.length ? (obs.incomplete ? 'Some monitor relays did not answer: the numbers may be low.' : '') : 'No relay reports yet.');
  liveText.textContent = 'live';
  liveDot.classList.remove('stale');
  subscribeReports(
    {},
    (report) => {
      const seen = report.observation?.seen ?? report.delta?.seen ?? now();
      reportTimes.push(seen);
      while (reportTimes.length && reportTimes[0] < now() - MINUTES * 60 && reportTimes.length > 1) reportTimes.shift();
      lastReport = Math.max(lastReport ?? 0, seen);
      if (report.observation) observations.push(report.observation);
      schedulePaint();
    },
    (reason) => {
      liveDot.classList.add('off');
      liveText.textContent = reason ? `stream closed: ${reason}` : 'stream closed';
      liveAgo.textContent = '';
      lastReport = null;
    },
  );
  tick();
} catch (error) {
  app.status(error instanceof NoOutbox ? error.message : `Could not read monitor data: ${String(error)}`, 'error');
  liveText.textContent = 'offline';
  liveDot.classList.add('off');
}
app.ready();
