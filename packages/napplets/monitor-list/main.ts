// Monitors (T1): every NIP-66 monitor in one table. A green dot when its
// newest relay report (30166) is within twice its announced frequency, red
// otherwise; the relay count opens relay-list?monitor=, the globe links open
// monitor-globe and report-globe for monitors that publish a geohash, and a
// row opens the monitor napplet. Accepts napplet:monitor-list/open?network=.
// Monitors show their profile name and photo (kit/identity.ts). Inactive
// monitors (kit/activity.ts) are hidden until the "inactive" chip shows them,
// dimmed; the chip is remembered.

import { boot } from '../kit/app.ts';
import { loadActivity } from '../kit/activity.ts';
import { loadMonitors, loadObservations, NoOutbox, subscribeReports } from '../kit/data.ts';
import { h } from '../kit/dom.ts';
import { npubOf, searchText, who } from '../kit/identity.ts';
import { indexerButton, startIndexers } from '../kit/indexers.ts';
import { onProfiles } from '../kit/profiles.ts';
import { link, onOpen, openNapplet } from '../kit/links.ts';
import { ago, type Monitor, type Observation } from '../kit/nip66.ts';
import { loadPrefs, savePrefs } from '../kit/prefs.ts';
import { DataTable } from '../kit/table.ts';
import { count, networkPicker, searchBox } from '../kit/toolbar.ts';
import { buildRows, frequency, type Row } from './src/rows.ts';
import './src/styles.css';

const ME = 'monitor-list';
const prefs = await loadPrefs('monitor-list', { sort: 'relays', dir: 'desc', network: '', filter: '', inactive: false });
const app = await boot();
const indexers = await startIndexers();
const npub = npubOf;

/** A link to the monitor napplet showing the monitor's avatar and name. */
function monitorLink(hex: string): HTMLElement {
  const el = link(ME, 'monitor', { pubkey: hex }, '', { title: 'Open this monitor' });
  el.append(who(hex));
  return el;
}

const table = new DataTable<Row>({
  rowKey: (r) => r.monitor.pubkey,
  sort: { key: prefs.sort, dir: prefs.dir === 'asc' ? 'asc' : 'desc' },
  onSort: (sort) => {
    prefs.sort = sort.key;
    prefs.dir = sort.dir;
    savePrefs('monitor-list', prefs);
  },
  onActivate: (r) => void openNapplet(ME, 'monitor', { pubkey: r.monitor.pubkey }).catch(() => {}),
  empty: 'No monitors match.',
  rowClass: (r) => (active.has(r.monitor.pubkey) || !activityKnown ? null : 'inactive'),
  columns: [
    {
      key: 'monitor',
      label: 'monitor',
      value: (r) => `${searchText(r.monitor.pubkey)} ${r.monitor.country ?? ''} ${r.monitor.city ?? ''}`,
      title: (r) => `${npub(r.monitor.pubkey)}\n${!active.has(r.monitor.pubkey) ? 'inactive: nothing within twice its frequency' : r.fresh ? 'reporting on schedule' : r.lastReport ? 'behind schedule' : 'no reports seen'}`,
      render: (r) =>
        h('span', { 'data-active': String(active.has(r.monitor.pubkey)), style: 'display:inline-flex;align-items:center;max-width:100%;min-width:0' },
          h('span', { class: r.fresh ? 'dot' : 'dot off', 'data-fresh': String(r.fresh), 'aria-label': r.fresh ? 'on schedule' : 'behind schedule' }),
          monitorLink(r.monitor.pubkey)),
    },
    { key: 'cc', label: 'cc', width: 40, compact: true, value: (r) => r.monitor.country, render: (r) => r.monitor.country ?? h('span', { class: 'muted' }, '—'), title: (r) => r.monitor.city ?? r.monitor.country ?? '' },
    { key: 'networks', label: 'networks', width: 90, compact: true, value: (r) => r.networks.join(' '), title: (r) => r.networks.join(', ') },
    { key: 'freq', label: 'freq', width: 50, numeric: true, value: (r) => r.monitor.frequency, render: (r) => frequency(r.monitor.frequency) },
    {
      key: 'checks',
      label: 'checks',
      width: 240,
      compact: true,
      value: (r) => r.monitor.checks.join(' '),
      title: (r) => r.monitor.checks.join(', '),
      render: (r) => h('span', {}, ...r.monitor.checks.map((c) => h('span', { class: 'pill' }, c))),
    },
    {
      key: 'relays',
      label: 'relays',
      width: 74,
      numeric: true,
      value: (r) => r.relays,
      render: (r) => link(ME, 'relay-list', { monitor: r.monitor.pubkey, network: network || undefined }, String(r.relays), { title: 'Relays this monitor reports' }),
    },
    {
      key: 'globes',
      label: 'globes',
      width: 74,
      compact: true,
      value: (r) => (r.geo ? 1 : 0),
      render: (r) =>
        r.geo
          ? h('span', {},
              link(ME, 'monitor-globe', { monitor: r.monitor.pubkey }, '◎', { title: 'Where this monitor sees relays (monitor-globe)' }),
              ' ',
              link(ME, 'report-globe', { monitors: r.monitor.pubkey }, '✷', { title: 'Reports from this monitor, live (report-globe)' }))
          : h('span', { class: 'muted' }, 'no geo'),
    },
    { key: 'seen', label: 'seen', width: 48, numeric: true, value: (r) => r.seen, render: (r) => ago(r.seen), title: (r) => new Date(r.seen * 1000).toISOString() },
  ],
});

let network = prefs.network;
let monitors: Monitor[] = [];
/** Active monitors (kit/activity.ts); until known, every monitor counts as active. */
let active = new Set<string>();
let activityKnown = false;
const observations: Observation[] = [];
const counter = count();
counter.classList.add('hide-compact');
const picker = networkPicker(network, (value) => setNetwork(value));
const search = searchBox((text) => {
  table.setFilter(text);
  prefs.filter = text;
  savePrefs('monitor-list', prefs);
});
search.value = prefs.filter;
table.setFilter(prefs.filter);
const inactiveChip = h('button', { type: 'button', class: 'chip toggle', 'data-testid': 'inactive', 'aria-pressed': String(prefs.inactive), title: 'Show monitors that published nothing within twice their frequency' }, 'inactive');
inactiveChip.addEventListener('click', () => {
  prefs.inactive = !prefs.inactive;
  inactiveChip.setAttribute('aria-pressed', String(prefs.inactive));
  savePrefs('monitor-list', prefs);
  paint();
});
app.toolbar.append(search, picker.el, inactiveChip, counter, indexerButton(indexers, app.body));
app.body.prepend(table.el);

let pending = false;
function schedulePaint(): void {
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => {
    pending = false;
    paint();
  });
}

function paint(): void {
  const all = buildRows(monitors, observations, network);
  const rows = prefs.inactive || !activityKnown ? all : all.filter((r) => active.has(r.monitor.pubkey));
  table.setRows(rows);
  const hidden = all.length - rows.length;
  counter.textContent = `${rows.length} monitor${rows.length === 1 ? '' : 's'}`;
  counter.title = hidden ? `${hidden} inactive hidden` : '';
  const inactive = all.filter((r) => activityKnown && !active.has(r.monitor.pubkey)).length;
  // the word goes in the compact tier (.tb .label); the count stays
  inactiveChip.replaceChildren('⊘', h('span', { class: 'label' }, ' inactive'), inactive ? ` ${inactive}` : '');
  inactiveChip.setAttribute('aria-label', `Show inactive monitors${inactive ? ` (${inactive})` : ''}`);
}
// a name arriving changes what the filter matches
onProfiles(() => schedulePaint());

function setNetwork(value: string): void {
  network = value;
  picker.set(value);
  prefs.network = value;
  savePrefs('monitor-list', prefs);
  paint();
}

onOpen(ME, ({ params }) => {
  if (params.network !== undefined) setNetwork(['clearnet', 'tor', 'i2p'].includes(params.network) ? params.network : '');
});

try {
  const [m, o] = await Promise.all([loadMonitors(), loadObservations({ limit: 5000 })]);
  monitors = m.items;
  observations.push(...o.items);
  active = await loadActivity(monitors, observations);
  activityKnown = true;
  paint();
  app.status(monitors.length ? (m.incomplete || o.incomplete ? 'Some monitor relays did not answer; the list may be partial.' : '') : 'No monitor announcements found.');
  try {
    subscribeReports({}, (report) => {
      if (!report.observation) return;
      observations.push(report.observation);
      schedulePaint();
    });
  } catch {
    // live updates are a bonus; the table stands without them
  }
} catch (error) {
  app.status(error instanceof NoOutbox ? error.message : `Could not read monitor data: ${String(error)}`, 'error');
}
app.ready();
