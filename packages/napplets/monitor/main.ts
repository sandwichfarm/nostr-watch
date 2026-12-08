// monitor: one NIP-66 monitor's profile. Cadence, freshness (last report
// against 2x its frequency), location, networks, checks, timeouts, client, the
// open-RTT distribution of its reports and its latest reports (-> relay).
// Without a pubkey it shows a compact picker of the active monitors
// (kit/activity.ts). Monitors show their profile name and photo (kit/identity.ts).

import './src/styles.css';
import { boot } from '../kit/app.ts';
import { loadDeltas, loadMonitors, loadObservations, NoOutbox } from '../kit/data.ts';
import { isFresh, shortUrl, type Monitor, type Observation } from '../kit/nip66.ts';
import { columns, tile } from '../kit/charts.ts';
import { loadActivity } from '../kit/activity.ts';
import { h } from '../kit/dom.ts';
import { npubOf, searchText, shortNpub, who } from '../kit/identity.ts';
import { indexerButton, startIndexers } from '../kit/indexers.ts';
import { link, onOpen } from '../kit/links.ts';
import { loadPrefs, savePrefs } from '../kit/prefs.ts';
import { searchBox, spacer } from '../kit/toolbar.ts';
import { colours, onColours } from '../kit/theme.ts';
import { duration, lastSeen, latestPerRelay, parsePubkey, place, rttBins } from './src/logic.ts';
import { ago } from '../kit/nip66.ts';

const app = await boot();
const prefs = await loadPrefs('monitor', { pubkey: '' });
const indexers = await startIndexers();
const ixButton = indexerButton(indexers, app.body);
let monitors: Monitor[] = [];
/** Active monitors; null until known (the picker waits for it). */
let active: Set<string> | null = null;
let current: string | null = null;
let token = 0;
let repaint: () => void = () => {};
onColours(() => repaint());

function clear(): void {
  app.toolbar.replaceChildren();
  for (const el of [...app.body.children]) if (!el.classList.contains('status') && !el.classList.contains('ix-panel')) el.remove();
}

function picker(filter = ''): void {
  current = null;
  repaint = () => {};
  clear();
  const list = h('div', { class: 'pick', 'data-testid': 'picker' });
  const paint = (text: string) => {
    const q = text.trim().toLowerCase();
    const rows = monitors
      .filter((m) => !active || active.has(m.pubkey))
      .filter((m) => !q || searchText(m.pubkey).toLowerCase().includes(q) || place(m).toLowerCase().includes(q) || (m.client ?? '').toLowerCase().includes(q))
      .sort((a, b) => b.seen - a.seen);
    list.replaceChildren(
      ...rows.map((m) => {
        const button = h('button', { type: 'button', 'data-pubkey': m.pubkey, title: npubOf(m.pubkey) },
          h('span', { class: `dot ${isFresh(m, m.seen) ? '' : 'stale'}` }),
          h('span', { class: 'key' }, who(m.pubkey)),
          h('span', { class: 'grow muted' }, place(m)),
          h('span', { class: 'muted hide-tiny' }, duration(m.frequency)));
        button.addEventListener('click', () => void show(m.pubkey));
        return button;
      }),
    );
    app.status(rows.length ? '' : 'No monitors match.');
  };
  const search = searchBox(paint, 'pick a monitor…');
  search.value = filter;
  const shown = active ? active.size : monitors.length;
  const hidden = monitors.length - shown;
  app.toolbar.append(search, spacer(), h('span', { class: 'muted hide-compact', 'data-testid': 'picker-count', title: hidden ? `${hidden} inactive monitors (nothing within twice their frequency) are not listed` : '' }, `${shown} active monitor${shown === 1 ? '' : 's'}`), ixButton);
  app.body.prepend(list);
  paint(filter);
}

async function show(pubkey: string): Promise<void> {
  const mine = ++token;
  current = pubkey;
  prefs.pubkey = pubkey;
  savePrefs('monitor', prefs);
  clear();
  const monitor = monitors.find((m) => m.pubkey === pubkey) ?? null;
  const back = h('button', { type: 'button', class: 'btn hide-tiny', title: 'Pick another monitor', 'data-testid': 'change' }, '⇄');
  back.addEventListener('click', () => picker());
  const dot = h('span', { class: 'dot stale', 'data-testid': 'fresh' });
  app.toolbar.append(dot, h('span', { class: 'in grow', 'data-testid': 'pubkey', title: pubkey, style: 'color:var(--fg)' }, who(pubkey)), back, spacer());
  if (monitor?.geohash) {
    app.toolbar.append(
      link('monitor', 'report-globe', { monitors: pubkey }, 'report-globe', { className: 'hide-compact' }),
      link('monitor', 'monitor-globe', { monitor: pubkey }, 'monitor-globe', { className: 'hide-compact' }),
    );
  }
  app.toolbar.append(link('monitor', 'relay-list', { monitor: pubkey }, 'relay-list'), ixButton);
  app.status('Loading reports…');

  let reports: Observation[] = [];
  let deltaTimes: number[] = [];
  try {
    const [obs, deltas] = await Promise.all([
      loadObservations({ monitors: [pubkey] }),
      loadDeltas({ monitors: [pubkey], limit: 200 }).catch(() => ({ items: [], incomplete: true })),
    ]);
    reports = latestPerRelay(obs.items.filter((o) => o.monitor === pubkey));
    deltaTimes = deltas.items.filter((d) => d.monitor === pubkey).map((d) => d.seen);
  } catch (error) {
    if (mine !== token) return;
    app.status(error instanceof NoOutbox ? error.message : `Could not read this monitor's reports: ${String(error)}`, 'error');
    return;
  }
  if (mine !== token) return;

  const last = lastSeen([...reports.map((r) => r.seen), ...deltaTimes]);
  const fresh = monitor ? isFresh(monitor, last) : false;
  dot.className = `dot ${last === null ? 'off' : fresh ? '' : 'stale'}`;
  dot.title = last === null ? 'no reports' : fresh ? 'reporting on time' : 'late: no report within 2× its frequency';

  const head = h('div', { class: 'mon-head hide-short', 'data-testid': 'header' }, who(pubkey, { size: 'lg' }),
    h('div', { class: 'muted mon-sub', title: npubOf(pubkey) }, [shortNpub(pubkey), monitor?.frequency ? `every ${duration(monitor.frequency)}` : null, last === null ? 'no reports' : `last report ${ago(last)} ago`].filter(Boolean).join(' · ')));
  const left = h('div', { class: 'mon-left' },
    head,
    h('div', { class: 'tiles' },
      tile('cadence', duration(monitor?.frequency), undefined, 'cadence'),
      tile('last report', last === null ? '—' : ago(last), h('span', { class: `s ${fresh ? 'pri' : 'bad'}` }, last === null ? 'no reports' : fresh ? 'on time' : 'late'), 'last-report'),
      tile('relays', String(reports.length), undefined, 'relays')),
    kv(monitor));
  const chart = h('div', { 'data-testid': 'rtt' });
  const feed = h('div', { class: 'feed', 'data-testid': 'reports' },
    ...reports.slice(0, 60).map((r) => h('div', {},
      h('span', { class: `dot ${r.rtt.open != null ? '' : 'off'}` }),
      link('monitor', 'relay', { url: r.url }, shortUrl(r.url), { title: r.url }),
      h('span', { class: 'muted' }, r.rtt.open != null ? `${r.rtt.open}ms` : '—'),
      h('span', { class: 'muted hide-compact' }, ago(r.seen)))));
  const right = h('div', { class: 'mon-right' }, h('div', { class: 'sec' }, 'open rtt distribution of its reports'), chart,
    h('div', { class: 'sec', style: 'margin-top:8px' }, 'latest reports'), feed);
  const bins = rttBins(reports.map((r) => r.rtt.open));
  repaint = () => chart.replaceChildren(columns(bins.map((_, i) => (i % 4 ? '' : String(i * 125))), [{ values: bins, color: colours().primary, label: 'relays' }], { height: 110, labelEvery: 4 }));
  repaint();
  app.body.prepend(h('div', { class: 'panes', 'data-testid': 'profile' }, left, right));
  app.status(reports.length ? '' : monitor ? 'This monitor has no relay reports on the NIP-66 relays.' : 'No announcement or reports from this pubkey.');
}

function kv(monitor: Monitor | null): HTMLElement {
  if (!monitor) return h('div', { class: 'muted' }, 'No announcement (kind 10166) from this monitor.');
  const timeouts = Object.entries(monitor.timeouts).map(([k, v]) => `${k} ${v}ms`).join(', ');
  return h('dl', { class: 'kv', 'data-testid': 'details' },
    h('dt', {}, 'location'), h('dd', {}, place(monitor) || '—', ' ', h('span', { class: 'muted' }, monitor.geohash ?? '')),
    h('dt', {}, 'networks'), h('dd', {}, monitor.networks.join(', ') || 'clearnet'),
    h('dt', {}, 'checks'), h('dd', {}, ...(monitor.checks.length ? monitor.checks.map((c) => h('span', { class: 'pill' }, c)) : ['—'])),
    h('dt', {}, 'timeouts'), h('dd', { title: timeouts }, timeouts || '—'),
    h('dt', {}, 'client'), h('dd', {}, monitor.client ?? '—'),
    h('dt', {}, 'announced'), h('dd', {}, `${ago(monitor.seen)} ago`));
}

let opened: string | null = null;
onOpen('monitor', ({ params }) => {
  const pubkey = parsePubkey(params.pubkey);
  if (!pubkey) return;
  opened = pubkey;
  if (monitors.length || current !== null) void show(pubkey);
});

try {
  app.status('Loading monitors…');
  monitors = (await loadMonitors()).items;
  // activity is for the picker only: a monitor named by intent or remembered opens without waiting for it
  const activity = loadActivity(monitors).then((set) => {
    active = set;
    if (current === null) picker((app.toolbar.querySelector('input') as HTMLInputElement | null)?.value ?? '');
  });
  const start = opened ?? parsePubkey(prefs.pubkey);
  if (start) await show(start);
  else await activity;
} catch (error) {
  app.status(error instanceof NoOutbox ? error.message : `Could not read monitor data: ${String(error)}`, 'error');
}
app.ready();
