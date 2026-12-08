// monitor-consensus: for relays seen by two or more monitors, median open RTT
// by monitor region × relay region, and how often pairs of the busiest
// monitors agree a relay is up. Clicking a cell lists the relays behind it.

import { boot } from '../kit/app.ts';
import { heatGrid } from '../kit/charts.ts';
import { loadDeltas, loadMonitors, loadObservations, NoOutbox } from '../kit/data.ts';
import { h, shortKey } from '../kit/dom.ts';
import { link, onOpen } from '../kit/links.ts';
import { shortUrl } from '../kit/nip66.ts';
import { loadPrefs, savePrefs } from '../kit/prefs.ts';
import { count, networkPicker, spacer } from '../kit/toolbar.ts';
import { agreement, monitorRegions, regionGrid, relayRegions, shared, verdicts, type Agreement, type Grid } from './src/consensus.ts';

const NAME = 'monitor-consensus' as const;
const prefs = await loadPrefs(NAME, { network: 'clearnet', cell: '' });
const app = await boot();

const picker = networkPicker(prefs.network, (network) => setNetwork(network));
const counter = count();
app.toolbar.append(picker.el, spacer(), counter);

const heatPane = h('div', { 'data-testid': 'heat' });
const agreePane = h('div', { 'data-testid': 'agreement' });
const detail = h('div', { 'data-testid': 'detail' });
app.body.append(h('div', { class: 'panes' }, heatPane, agreePane, detail));

let grid: Grid | null = null;
let agree: Agreement | null = null;
let generation = 0;

function setNetwork(network: string): void {
  prefs.network = network;
  prefs.cell = '';
  picker.set(network);
  savePrefs(NAME, prefs);
  void load();
}

function select(cell: string): void {
  prefs.cell = cell;
  savePrefs(NAME, prefs);
  renderDetail();
}

function relayList(urls: string[]): HTMLElement {
  const list = h('ul', { style: 'list-style:none;margin:0;padding:0;display:grid;gap:2px', 'data-testid': 'relays' });
  for (const url of urls) list.append(h('li', {}, link(NAME, 'relay', { url }, shortUrl(url), { title: url })));
  return list;
}

function renderDetail(): void {
  const [kind, a, b] = prefs.cell.split(':');
  const i = Number(a);
  const j = Number(b);
  if (kind === 'heat' && grid?.relays[i]?.[j]) {
    const urls = grid.relays[i][j];
    detail.replaceChildren(h('div', { class: 'sec' }, `${grid.rows[i]} monitors → ${grid.cols[j]} relays: ${urls.length}`), relayList(urls));
  } else if (kind === 'agree' && agree?.disputed[i]?.[j]) {
    const urls = agree.disputed[i][j];
    detail.replaceChildren(
      h('div', { class: 'sec' }, `disputed by ${shortKey(agree.monitors[i])} × ${shortKey(agree.monitors[j])}: ${urls.length} of ${agree.common[i][j]}`),
      urls.length ? relayList(urls) : h('div', { class: 'muted' }, 'they agree on every relay they share'),
    );
  } else {
    detail.replaceChildren(h('div', { class: 'sec' }, 'relays'), h('div', { class: 'muted' }, 'click a cell to list its relays'));
  }
}

function agreementTable(m: Agreement): HTMLTableElement {
  const table = h('table', { class: 'heat', style: 'border-collapse:collapse;font-size:11px' });
  table.append(h('tr', {}, h('td', {}), ...m.monitors.map((p) => h('td', { class: 'muted', style: 'padding:2px 4px;text-align:center', title: p }, p.slice(0, 4)))));
  m.monitors.forEach((p, i) => {
    const tr = h('tr', {}, h('td', { style: 'padding-right:6px' }, link(NAME, 'monitor', { pubkey: p }, shortKey(p), { title: p })));
    m.monitors.forEach((_, j) => {
      const v = m.values[i][j];
      const td = h('td', {
        'data-cell': `${i},${j}`,
        title: v === null ? 'no shared relays' : `${m.common[i][j]} shared, ${m.disputed[i][j].length} disputed`,
        style: `min-width:26px;height:20px;padding:0 3px;text-align:center;color:var(--fg);background:color-mix(in srgb, var(--primary) ${v === null ? 0 : Math.round(6 + Math.max(0, v - 50) * 0.6)}%, var(--bg));${v !== null && i !== j ? 'cursor:pointer' : ''}`,
      }, v === null ? '·' : String(v));
      if (v !== null && i !== j) td.addEventListener('click', () => select(`agree:${i}:${j}`));
      tr.append(td);
    });
    table.append(tr);
  });
  return table;
}

async function load(): Promise<void> {
  const mine = ++generation;
  app.status('loading monitor reports…');
  try {
    const network = prefs.network || undefined;
    const [monitors, observations, deltas] = await Promise.all([loadMonitors(), loadObservations({ network }), loadDeltas()]);
    if (mine !== generation) return;
    const v = shared(verdicts(observations.items, deltas.items));
    grid = regionGrid(v, monitorRegions(monitors.items), relayRegions(observations.items));
    agree = agreement(v, 6);
    counter.textContent = `relays watched by ≥2 monitors: ${v.size}`;
    counter.classList.add('hide-compact');
    heatPane.replaceChildren(
      h('div', { class: 'sec' }, 'median open rtt (ms), monitor region × relay region'),
      grid.rows.length
        ? h('div', { style: 'overflow:auto' }, heatGrid(grid.rows, grid.cols, grid.values, { corner: 'mon ↓ relay →', onClick: (r, c) => select(`heat:${r}:${c}`) }))
        : h('div', { class: 'muted' }, 'no monitors or relays with a location'),
    );
    agreePane.replaceChildren(
      h('div', { class: 'sec' }, 'online/offline agreement %'),
      agree.monitors.length > 1 ? h('div', { style: 'overflow:auto' }, agreementTable(agree)) : h('div', { class: 'muted' }, 'fewer than two monitors share relays'),
    );
    renderDetail();
    const incomplete = monitors.incomplete || observations.incomplete || deltas.incomplete;
    app.status(v.size === 0 ? 'no relays are watched by two or more monitors' : incomplete ? 'some monitor relays did not answer; partial data' : '');
  } catch (error) {
    if (mine !== generation) return;
    app.status(error instanceof NoOutbox ? error.message : `Could not read monitor data: ${String(error)}`, 'error');
  }
  app.ready();
}

onOpen(NAME, ({ params }) => {
  if (params.network !== undefined) setNetwork(params.network === 'all' ? '' : params.network);
});

await load();
