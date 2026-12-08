// relay-churn: relay status deltas (kind 1066) as changes per hour, and a
// feed of the changes (newest first) that grows live. Each relay links to
// `relay`. Accepts napplet:relay-churn/open?network=.

import { boot } from '../kit/app.ts';
import { loadDeltas, NoOutbox, subscribeReports } from '../kit/data.ts';
import { h, s } from '../kit/dom.ts';
import { link, onOpen } from '../kit/links.ts';
import { shortUrl, type Delta } from '../kit/nip66.ts';
import { loadPrefs, savePrefs } from '../kit/prefs.ts';
import { chip, segmented, spacer } from '../kit/toolbar.ts';
import { bins, changes, HOURS, networkOf, rttText, type Change, type Mode, type Window } from './src/churn.ts';

const PREFS = 'relay-churn';
const FEED_MAX = 200;
const prefs = await loadPrefs(PREFS, { window: '36h' as Window, mode: 'updown' as Mode, network: '' });
if (!(prefs.window in HOURS)) prefs.window = '36h';
if (prefs.mode !== 'updown' && prefs.mode !== 'rtt') prefs.mode = 'updown';

const app = await boot();
const save = () => savePrefs(PREFS, prefs);

const windowSeg = segmented<Window>(
  (['6h', '36h', '7d'] as Window[]).map((value) => ({ value, label: value, title: `last ${value}` })),
  prefs.window,
  (value) => {
    prefs.window = value;
    save();
    render();
  },
  'Window',
);
const modeSeg = segmented<Mode>(
  [
    { value: 'updown', label: 'up/down', title: 'relays answering or not' },
    { value: 'rtt', label: 'rtt shift', title: 'open RTT moved by 25% or more' },
  ],
  prefs.mode,
  (value) => {
    prefs.mode = value;
    save();
    render();
  },
  'Change',
);
modeSeg.el.classList.add('hide-tiny');
const chips = h('span', { style: 'display:contents' });
const live = h('span', { class: 'muted hide-tiny', 'data-testid': 'live', title: 'new deltas appear as monitors publish them' }, '');
app.toolbar.append(windowSeg.el, modeSeg.el, chips, spacer(), live);

const chartBox = h('div', { class: 'chart-box', 'data-testid': 'chart' });
const feed = h('div', { class: 'feed', 'data-testid': 'feed', role: 'list' });
const style = h('style', {}, `
  .body { display: grid; grid-template-rows: minmax(56px, 128px) minmax(0, 1fr); gap: 6px; padding: 8px; }
  .chart-box { display: grid; grid-template-rows: auto minmax(0, 1fr) 14px; min-height: 0; }
  .chart-box svg { width: 100%; height: 100%; display: block; }
  .axis { position: relative; font-size: 10px; color: var(--muted); overflow: hidden; }
  .axis span { position: absolute; top: 0; transform: translateX(-50%); white-space: nowrap; }
  .feed { overflow: auto; min-height: 0; }
  .feed .row { display: grid; grid-template-columns: 40px 12px minmax(0, 1fr) auto; gap: 6px; align-items: center; height: 20px; }
  .feed .row > * { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .feed .row.fresh { background: color-mix(in srgb, var(--primary) 8%, transparent); }
  @container (max-width: 240px) { .body { padding: 4px; gap: 4px; } .feed .row { grid-template-columns: 12px minmax(0, 1fr) auto; } .feed .t { display: none; } .axis .odd { display: none; } }
`);
document.head.append(style);

let deltas: Delta[] = [];
let loaded = false;
const fresh = new Set<Delta>();

function setNetwork(network: string): void {
  prefs.network = network;
  save();
  chips.replaceChildren(network ? chip('network', network, () => setNetwork('')) : '');
  render();
}

function chart(list: Change[], hours: number, now: number): void {
  const data = bins(list, hours, now);
  const W = 600;
  const H = 100;
  const bw = W / hours;
  const rtt = prefs.mode === 'rtt';
  const max = Math.max(1, ...data.map((b) => (rtt ? b.shift : b.up + b.down)));
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': 'changes per hour' });
  for (const t of [0.5, 1]) svg.append(s('line', { x1: 0, x2: W, y1: H - t * H, y2: H - t * H, stroke: 'var(--rule)', 'vector-effect': 'non-scaling-stroke' }));
  data.forEach((b, i) => {
    const x = i * bw + Math.min(1, bw * 0.1);
    const w = Math.max(0.5, bw - Math.min(2, bw * 0.2));
    const when = `${b.hoursAgo}h–${b.hoursAgo - 1}h ago`;
    const parts = rtt ? [{ v: b.shift, c: 'var(--warn)', n: 'rtt shifts' }] : [{ v: b.up, c: 'var(--primary)', n: 'up' }, { v: b.down, c: 'var(--bad)', n: 'down' }];
    let y = H;
    const g = s('g', { 'data-bin': i });
    for (const p of parts) {
      if (!p.v) continue;
      const ph = (p.v / max) * (H - 2);
      y -= ph;
      g.append(s('rect', { x, y, width: w, height: ph, fill: p.c, opacity: 0.85 }));
    }
    g.append(s('title', {}, `${when}: ${parts.map((p) => `${p.v} ${p.n}`).join(', ')}`));
    svg.append(g);
  });
  const every = hours <= 6 ? 1 : hours <= 36 ? 6 : 24;
  const axis = h('div', { class: 'axis' });
  for (let i = 0; i < hours; i += every) {
    const ago = hours - i;
    axis.append(h('span', { class: (i / every) % 2 ? 'odd' : null, style: `left:${Math.max(4, (i / hours) * 100)}%` }, hours > 36 ? `-${ago / 24}d` : `-${ago}h`));
  }
  const total = data.reduce((n, b) => n + (rtt ? b.shift : b.up + b.down), 0);
  chartBox.replaceChildren(h('div', { class: 'sec' }, rtt ? `rtt shifts per hour · ${total}` : `changes per hour · ${total}`), svg, axis);
}

function row(c: Change): HTMLElement {
  const d = c.delta;
  const time = new Date(d.seen * 1000).toISOString().slice(11, 16);
  return h(
    'div',
    { class: `row${fresh.has(d) ? ' fresh' : ''}`, role: 'listitem', 'data-url': d.url },
    h('span', { class: 'muted t', title: new Date(d.seen * 1000).toISOString() }, time),
    h('span', { class: d.up ? 'pri' : 'bad', 'aria-label': d.up ? 'up' : 'down' }, d.up ? '▲' : '▼'),
    link('relay-churn', 'relay', { url: d.url }, shortUrl(d.url), { title: d.url }),
    h('span', { class: c.shift ? 'warn' : 'muted' }, rttText(c)),
  );
}

function render(): void {
  windowSeg.set(prefs.window);
  modeSeg.set(prefs.mode);
  if (!loaded) return;
  const hours = HOURS[prefs.window];
  const now = Math.floor(Date.now() / 1000);
  const inNetwork = prefs.network ? deltas.filter((d) => networkOf(d.url) === prefs.network) : deltas;
  const list = changes(inNetwork).filter((c) => now - c.delta.seen < hours * 3600);
  chart(list, hours, now);
  const shown = (prefs.mode === 'rtt' ? list.filter((c) => c.shift) : list).slice(0, FEED_MAX);
  feed.replaceChildren(...shown.map(row));
  if (shown.length === 0) {
    const what = prefs.mode === 'rtt' ? 'No RTT shifts' : 'No changes';
    app.status(`${what} in the last ${prefs.window}${prefs.network ? ` on ${prefs.network}` : ''}.`);
  } else app.status('');
}

onOpen('relay-churn', ({ params }) => setNetwork(params.network ?? ''));
chips.replaceChildren(prefs.network ? chip('network', prefs.network, () => setNetwork('')) : '');
app.body.prepend(chartBox, feed);
app.status('Reading deltas…');

try {
  const since = Math.floor(Date.now() / 1000) - HOURS['7d'] * 3600;
  const result = await loadDeltas({ since, limit: 5000 });
  deltas = result.items;
  loaded = true;
  render();
  if (result.incomplete && deltas.length) live.textContent = 'partial';
  try {
    subscribeReports(
      {},
      (report) => {
        if (!report.delta) return;
        deltas.push(report.delta);
        fresh.add(report.delta);
        render();
      },
      () => (live.textContent = 'closed'),
    );
    live.textContent = 'live';
  } catch {
    live.textContent = '';
  }
} catch (error) {
  app.status(error instanceof NoOutbox ? error.message : `Could not read deltas: ${String(error)}`, 'error');
}
app.ready();
