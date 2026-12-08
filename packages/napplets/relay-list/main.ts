// relay-list: every relay the NIP-66 monitors report (NAP-OUTBOX), as a
// DataTable. Its `napplet:relay-list/open` params become the network picker
// and removable chips; a row (or its url) opens `relay`. Sort, network, filter
// text and chips are remembered (NAP-STORAGE).

import { boot } from '../kit/app.ts';
import { loadObservations, NoOutbox } from '../kit/data.ts';
import { fmt, h } from '../kit/dom.ts';
import { who } from '../kit/identity.ts';
import { indexerButton, startIndexers } from '../kit/indexers.ts';
import { has } from '../kit/domains.ts';
import { link, onOpen, openNapplet } from '../kit/links.ts';
import { foldRelays, shortUrl, softwareName, type Relay } from '../kit/nip66.ts';
import { loadPrefs, savePrefs } from '../kit/prefs.ts';
import { DataTable, type Column } from '../kit/table.ts';
import { chip, count, networkPicker, searchBox } from '../kit/toolbar.ts';
import './styles.css';
import { CHIPS, fromParams, matches, requirementFlags, type Chips, type Filters } from './src/filters.ts';

const app = await boot();
const defaults = { sortKey: 'open', sortDir: 'asc', network: '', text: '', chips: {} as Record<string, string> };
const prefs = await loadPrefs('relay-list', defaults);
const filters: Filters = { network: prefs.network, chips: {} };
for (const name of CHIPS) if (typeof prefs.chips[name] === 'string' && prefs.chips[name]) filters.chips[name] = prefs.chips[name];

let relays: Relay[] = [];
let loaded = false;

const save = () =>
  savePrefs('relay-list', { sortKey: table.sorting.key, sortDir: table.sorting.dir, network: filters.network, text: search.value, chips: filters.chips as Record<string, string> });

const relayLink = (url: string) => link('relay-list', 'relay', { url }, shortUrl(url), { title: `Open ${url} in relay` });
const activate = (row: Relay) => void openNapplet('relay-list', 'relay', { url: row.url }).catch(() => {});

const columns: Column<Relay>[] = [
  { key: 'url', label: 'relay', value: (r) => shortUrl(r.url), render: (r) => h('span', { style: 'display:flex;align-items:center;min-width:0' }, h('span', { class: r.open === null ? 'dot off' : 'dot' }), relayLink(r.url)), title: (r) => r.url },
  { key: 'open', label: 'open', width: 70, numeric: true, value: (r) => r.open, render: (r) => fmt(r.open) },
  { key: 'read', label: 'read', width: 58, numeric: true, compact: true, value: (r) => r.read, render: (r) => fmt(r.read) },
  { key: 'software', label: 'software', width: 120, compact: true, value: (r) => softwareName(r.latest.software), title: (r) => [r.latest.software, r.latest.version].filter(Boolean).join(' ') },
  { key: 'isp', label: 'isp', width: 160, compact: true, value: (r) => r.latest.isp },
  { key: 'cc', label: 'cc', width: 40, value: (r) => r.latest.countryCode, title: (r) => r.latest.country ?? r.latest.countryCode ?? '' },
  { key: 'nips', label: 'nips', width: 52, numeric: true, compact: true, value: (r) => r.latest.nips.length, title: (r) => r.latest.nips.join(', ') },
  {
    key: 'req', label: 'req', width: 90, compact: true,
    value: (r) => requirementFlags(r).join(' ') || 'open',
    render: (r) => {
      const flags = requirementFlags(r);
      return flags.length ? h('span', {}, ...flags.map((f) => h('span', { class: 'pill' }, f))) : h('span', { class: 'muted' }, 'open');
    },
  },
];

const table = new DataTable<Relay>({
  columns,
  rowKey: (r) => r.url,
  sort: { key: columns.some((c) => c.key === prefs.sortKey) ? prefs.sortKey : 'open', dir: prefs.sortDir === 'desc' ? 'desc' : 'asc' },
  onSort: () => save(),
  onActivate: has('intent') ? activate : undefined,
  empty: 'No relay matches these filters.',
});

const search = searchBox((text) => {
  table.setFilter(text);
  save();
  paintCount();
});
search.value = prefs.text;
table.setFilter(prefs.text);
const picker = networkPicker(filters.network, (network) => {
  filters.network = network;
  apply();
});
picker.el.classList.add('hide-tiny');
const total = count();
total.classList.add('hide-tiny');
const indexers = await startIndexers();
app.toolbar.append(search, picker.el, total, indexerButton(indexers, app.body));
const chipRow = h('div', { class: 'chips', 'data-testid': 'chips' });
app.body.prepend(h('div', { class: 'rl' }, chipRow, table.el));

/** A monitor chip shows each monitor's avatar and name. */
function monitorValue(value: string): (Node | string)[] {
  return value.split(',').map((v) => v.trim()).filter(Boolean).flatMap((v, i) => [...(i ? [', '] : []), /^[0-9a-f]{64}$/i.test(v) ? who(v.toLowerCase()) : v]);
}

function paintChips(): void {
  chipRow.replaceChildren(
    ...CHIPS.filter((name) => filters.chips[name]).map((name) => {
      const el = chip(name, filters.chips[name]!, () => {
        delete filters.chips[name];
        apply();
      });
      if (name === 'monitor') el.querySelector('b')?.replaceChildren(...monitorValue(filters.chips[name]!));
      return el;
    }),
  );
}

function paintCount(): void {
  total.textContent = loaded ? `${table.rows.length} relay${table.rows.length === 1 ? '' : 's'}` : '';
}

function apply(): void {
  picker.set(filters.network);
  paintChips();
  save();
  if (!loaded) return;
  table.setRows(relays.filter((r) => matches(r, filters)));
  paintCount();
}

// An open intent sets the whole view: params it doesn't carry are cleared.
onOpen('relay-list', ({ params }) => {
  const next = fromParams(params);
  filters.network = next.network;
  filters.chips = next.chips as Chips;
  apply();
});

paintChips();
app.status('Loading relays…');
try {
  const { items, incomplete } = await loadObservations();
  relays = foldRelays(items);
  loaded = true;
  apply();
  app.status(relays.length === 0 ? 'No monitor has reported a relay yet.' : incomplete ? 'Some monitor relays did not answer: the list may be partial.' : '');
} catch (error) {
  app.status(error instanceof NoOutbox ? error.message : `Could not read monitor data: ${String(error)}`, 'error');
}
app.ready();
