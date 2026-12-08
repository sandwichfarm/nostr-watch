// Relay access policy: what relays require (R tags: auth, payment, restricted
// writes, proof of work) as one stacked bar per software, network or country.
// A segment opens relay-list with that group and requirement.

import { boot } from '../kit/app.ts';
import { loadObservations, NoOutbox } from '../kit/data.ts';
import { h } from '../kit/dom.ts';
import { link, onOpen } from '../kit/links.ts';
import { foldRelays, type Relay } from '../kit/nip66.ts';
import { loadPrefs, savePrefs } from '../kit/prefs.ts';
import { chip, count, segmented, spacer } from '../kit/toolbar.ts';
import { FLAGS, policyRows, totals, type GroupBy, type Kind, type PolicyRow } from './src/policy.ts';
import './src/styles.css';

const COLORS: Record<Kind, string> = { auth: 'var(--accent)', payment: 'var(--warn)', writes: 'var(--bad)', pow: '#b48cff', open: 'var(--primary)' };
const ORDER: Kind[] = ['open', ...FLAGS];
const LINK_KEY: Record<GroupBy, 'software' | 'network' | 'country'> = { software: 'software', network: 'network', country: 'country' };

const app = await boot();
const prefs = await loadPrefs('relay-policy', { group: 'software' as GroupBy });
if (!['software', 'network', 'country'].includes(prefs.group)) prefs.group = 'software';
let network = '';
let relays: Relay[] = [];
let loaded = false;

const groupSeg = segmented<GroupBy>(
  [
    { value: 'software', label: 'software', title: 'Group by software' },
    { value: 'network', label: 'network', title: 'Group by network' },
    { value: 'country', label: 'country', title: 'Group by country' },
  ],
  prefs.group,
  (value) => {
    prefs.group = value;
    savePrefs('relay-policy', prefs);
    render();
  },
  'Group by',
);
for (const button of groupSeg.el.querySelectorAll('button')) button.prepend(h('span', { class: 'hide-compact' }, 'by '));
const chips = h('span', { class: 'chips' });
const counter = count();
app.toolbar.append(groupSeg.el, chips, spacer(), counter);

const legend = h('div', { class: 'legend', 'data-testid': 'legend' });
const rowsEl = h('div', { class: 'rows', 'data-testid': 'rows' });
const foot = h('div', { class: 'foot muted hide-compact' }, 'click a segment to list those relays in relay-list');
const view = h('div', { class: 'policy' }, legend, rowsEl, foot);
app.body.prepend(view);

function paintChips(): void {
  chips.replaceChildren();
  if (network) chips.append(chip('network', network, () => setNetwork('')));
}

function segment(row: PolicyRow, kind: Kind, by: GroupBy): HTMLElement {
  const n = row.counts[kind];
  const params: Record<string, string> = { requires: kind };
  if (row.value) params[LINK_KEY[by]] = row.value;
  if (network && by !== 'network') params.network = network;
  const title = `${row.key}: ${kind} ${n} of ${row.relays}`;
  const el = link('relay-policy', 'relay-list', params, '', { title, className: 'segm' });
  el.dataset.kind = kind;
  el.style.flexGrow = String(n);
  el.style.background = COLORS[kind];
  el.setAttribute('aria-label', title);
  if (el.tagName === 'SPAN') el.title = title;
  return el;
}

function render(): void {
  if (!loaded) return;
  const by = prefs.group;
  groupSeg.set(by);
  paintChips();
  const shown = network ? relays.filter((r) => r.network === network) : relays;
  const rows = policyRows(shown, by);
  const sum = totals(rows);
  counter.textContent = `${sum.relays} relays`;
  legend.replaceChildren(
    ...ORDER.map((k) => h('span', { class: 'key', 'data-key': k }, h('i', { style: `background:${COLORS[k]}` }), k, h('span', { class: 'muted hide-compact' }, ` ${sum[k]}`))),
  );
  rowsEl.replaceChildren(
    ...rows.map((row) =>
      h(
        'div',
        { class: 'row', 'data-group': row.key },
        h('span', { class: 'name', title: row.key }, row.key),
        h('span', { class: 'bar' }, ...ORDER.filter((k) => row.counts[k] > 0).map((k) => segment(row, k, by))),
        h('span', { class: 'n muted' }, String(row.relays)),
      ),
    ),
  );
  app.status(rows.length === 0 ? (network ? `No relays reported on ${network}.` : 'No relays reported.') : '');
}

function setNetwork(value: string): void {
  network = value;
  render();
}

onOpen('relay-policy', ({ params }) => setNetwork(params.network ?? ''));

app.status('Reading monitor reports…');
try {
  const { items, incomplete } = await loadObservations();
  relays = foldRelays(items);
  loaded = true;
  render();
  if (incomplete && relays.length) app.status('Some monitor relays did not answer; counts may be partial.');
} catch (error) {
  app.status(error instanceof NoOutbox ? error.message : `Could not read monitor data: ${String(error)}`, 'error');
}
app.ready();
