// Relay latency: RTT histogram for open/read/write with a cumulative curve,
// over all monitors or split by monitor region. Reads 30166 (and 10166 for
// monitor locations) through NAP-OUTBOX; a bucket links to relay-list.

import './styles.css';
import { boot } from '../kit/app.ts';
import { loadMonitors, loadObservations, NoOutbox } from '../kit/data.ts';
import { foldMonitors, quantile, type Monitor, type Observation } from '../kit/nip66.ts';
import { columns, type Series } from '../kit/charts.ts';
import { chip, spacer } from '../kit/toolbar.ts';
import { link, onOpen, openNapplet } from '../kit/links.ts';
import { loadPrefs, savePrefs } from '../kit/prefs.ts';
import { decodeGeohash, regionOf, REGIONS, type Region } from '../kit/geo.ts';
import { fmt, h } from '../kit/dom.ts';
import { who } from '../kit/identity.ts';
import { indexerButton, startIndexers } from '../kit/indexers.ts';
import { binRange, bins, cdf, histogram, METRICS, samples, type Metric } from './src/hist.ts';

const PREFS = 'relay-latency/view';
const prefs = await loadPrefs(PREFS, { metrics: ['open', 'read'] as string[], group: 'all' });
let metrics = new Set<Metric>(prefs.metrics.filter((m): m is Metric => (METRICS as string[]).includes(m)));
if (!metrics.size) metrics.add('open');
let group: 'all' | 'region' = prefs.group === 'region' ? 'region' : 'all';
const filters: { network: string; monitor: string } = { network: '', monitor: '' };

const app = await boot();
const indexers = await startIndexers();
const save = () => savePrefs(PREFS, { metrics: METRICS.filter((m) => metrics.has(m)), group });

// Toolbar: metric toggles (several at once), grouping, the open intent's chips, the legend.
const metricSeg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Metrics' });
for (const m of METRICS) {
  const button = h('button', { type: 'button', 'data-metric': m, 'aria-pressed': String(metrics.has(m)), title: `${m} round-trip time` }, m);
  button.addEventListener('click', () => {
    if (metrics.has(m) && metrics.size === 1) return;
    if (metrics.has(m)) metrics.delete(m);
    else metrics.add(m);
    button.setAttribute('aria-pressed', String(metrics.has(m)));
    save();
    render();
  });
  metricSeg.append(button);
}
const groupSeg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Group by' });
const groupButtons = (['all', 'region'] as const).map((g) => {
  const button = h('button', { type: 'button', 'data-group': g, 'aria-pressed': String(group === g), title: g === 'all' ? 'All monitors together' : 'One series per monitor region' }, ...(g === 'all' ? ['all', h('span', { class: 'hide-compact' }, ' monitors')] : [h('span', { class: 'hide-compact' }, 'by '), 'region']));
  button.addEventListener('click', () => {
    group = g;
    for (const b of groupButtons) b.setAttribute('aria-pressed', String(b.dataset.group === g));
    save();
    render();
  });
  groupSeg.append(button);
  return button;
});
const chips = h('span', { class: 'chips' });
const legend = h('span', { class: 'legend hide-compact', 'data-testid': 'legend' });
app.toolbar.append(metricSeg, groupSeg, chips, spacer(), legend, indexerButton(indexers, app.body));

const plot = h('div', { class: 'plot', 'data-testid': 'chart' });
const readout = h('div', { class: 'readout', 'data-testid': 'readout' });
app.body.prepend(plot, readout);

let observations: Observation[] = [];
let monitors: Monitor[] = [];
let loaded = false;

function color(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#39ff88';
}
const METRIC_COLOR: Record<Metric, string> = { open: '--primary', read: '--lat-read', write: '--lat-write' };
const REGION_COLOR: Record<Region, string> = { NA: '--primary', SA: '--lat-write', EU: '--lat-read', AF: '--warn', AS: '--lat-as', OC: '--lat-oc' };

function regionsByMonitor(): Map<string, Region> {
  const out = new Map<string, Region>();
  for (const m of monitors) {
    const at = decodeGeohash(m.geohash);
    if (at) out.set(m.pubkey, regionOf(at));
  }
  return out;
}

function renderChips(): void {
  chips.replaceChildren();
  for (const name of ['network', 'monitor'] as const) {
    const value = filters[name];
    if (!value) continue;
    const el = chip(name, value, () => {
      filters[name] = '';
      renderChips();
      load();
    });
    if (name === 'monitor') el.querySelector('b')?.replaceChildren(who(value));
    chips.append(el);
  }
}

function render(): void {
  if (!loaded) return;
  const order = METRICS.filter((m) => metrics.has(m));
  // Series: one per selected metric, or, by region, one per region of the first selected metric.
  const located = regionsByMonitor();
  const sets: { label: string; color: string; values: number[] }[] = [];
  if (group === 'all') {
    for (const m of order) sets.push({ label: m, color: color(METRIC_COLOR[m]), values: samples(observations, m) });
  } else {
    const m = order[0];
    for (const r of REGIONS) {
      const values = samples(observations, m, (o) => located.get(o.monitor) === r);
      if (values.length) sets.push({ label: `${r} ${m}`, color: color(REGION_COLOR[r]), values });
    }
  }
  const all = sets.flatMap((x) => x.values);
  plot.replaceChildren();
  legend.replaceChildren();
  readout.replaceChildren();
  if (!all.length) {
    app.status(group === 'region' && !located.size ? 'No monitor announces a location; region grouping is empty.' : 'No RTT samples for this selection.');
    app.ready();
    return;
  }
  app.status('');
  const b = bins(all, plot.clientWidth < 360 ? 10 : 20);
  const series: Series[] = sets.map((x) => ({ label: x.label, color: x.color, values: histogram(x.values, b) }));
  const curve = cdf(histogram(all, b));
  const labels = b.edges.map((e, i) => (i === b.edges.length - 1 ? `${e}+` : String(e)));
  const w = Math.max(1, plot.clientWidth);
  const ht = Math.max(60, plot.clientHeight);
  const svg = columns(labels, series, {
    height: Math.round((600 * ht) / w),
    labelEvery: Math.max(1, Math.ceil(labels.length / Math.max(2, Math.floor(w / 60)))),
    line: { values: curve, color: color('--warn'), max: 1 },
    onClick: (i) => {
      const [lo, hi] = binRange(b, i);
      openNapplet('relay-latency', 'relay-list', { network: filters.network, monitor: filters.monitor }).then((r) => {
        app.status(r.ok ? '' : `relay-list did not open (${hi === null ? `${lo}+` : `${lo}–${hi}`} ms): ${r.error ?? 'declined'}`);
      }, (e: unknown) => app.status(String(e), 'error'));
    },
  });
  svg.setAttribute('aria-label', `RTT histogram, ${sets.map((x) => x.label).join(', ')}`);
  // the chart's viewBox is 600 wide: keep its text at 10 screen px whatever the frame's width
  for (const t of svg.querySelectorAll('text')) t.style.fontSize = `${(10 * 600) / w}px`;
  plot.append(svg);

  for (const x of sets) legend.append(h('span', {}, h('i', { style: `background:${x.color}` }), x.label));
  legend.append(h('span', {}, h('i', { class: 'line', style: `background:${color('--warn')}` }), 'cdf'));

  const parts = sets.map((x) => h('span', { 'data-series': x.label }, `p50 ${x.label} `, h('b', {}, fmt(quantile(x.values, 0.5), 'ms')), ` · p90 `, h('b', {}, fmt(quantile(x.values, 0.9), 'ms'))));
  readout.append(...parts.flatMap((p, i) => (i ? [h('span', { class: 'sep' }, ' · '), p] : [p])));
  readout.append(h('span', { class: 'sep hide-compact' }, ' · '), h('span', { class: 'hide-compact muted' }, `${all.length} samples · bucket click → `), link('relay-latency', 'relay-list', { network: filters.network, monitor: filters.monitor }, 'relay-list', { className: 'hide-compact' }));
  app.ready();
}

let generation = 0;
async function load(): Promise<void> {
  const mine = ++generation;
  loaded = false;
  app.status('Reading monitor reports…');
  try {
    const [obs, mons] = await Promise.all([
      loadObservations({ network: filters.network || undefined, monitors: filters.monitor ? [filters.monitor] : undefined }),
      monitors.length ? Promise.resolve({ items: monitors }) : loadMonitors().catch(() => ({ items: [] as Monitor[] })),
    ]);
    if (mine !== generation) return;
    observations = obs.items;
    monitors = foldMonitors(mons.items);
    loaded = true;
    render();
  } catch (error) {
    if (mine !== generation) return;
    plot.replaceChildren();
    app.status(error instanceof NoOutbox ? error.message : `Could not read monitor data: ${String(error)}`, 'error');
    app.ready();
  }
}

onOpen('relay-latency', ({ params }) => {
  filters.network = params.network ?? '';
  filters.monitor = /^[0-9a-f]{64}$/.test(params.monitor ?? '') ? params.monitor : '';
  renderChips();
  load();
});

new ResizeObserver(() => render()).observe(plot);
renderChips();
load();
