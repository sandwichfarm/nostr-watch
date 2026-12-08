// relay-hosting: how concentrated relay hosting is. A treemap of relays per
// ISP, ASN or country, the HHI index with its band, the top-1 and top-3
// share, and how many providers hold half the relays. A cell opens
// relay-list filtered to that provider or country.

import './src/styles.css';
import { boot } from '../kit/app.ts';
import { tile } from '../kit/charts.ts';
import { loadObservations, NoOutbox } from '../kit/data.ts';
import { h, pct } from '../kit/dom.ts';
import { link, onOpen } from '../kit/links.ts';
import { foldRelays, type Relay } from '../kit/nip66.ts';
import { loadPrefs, savePrefs } from '../kit/prefs.ts';
import { count, networkPicker, segmented, spacer } from '../kit/toolbar.ts';
import { concentration, GROUPINGS, hosting, labelOf, linkParams, treemap, type Grouping } from './src/model.ts';

const PREFS = 'relay-hosting';
/** At most this many providers get a cell, and only those with at least 1% of the relays; the rest share one. */
const CELLS = 24;
const COMPACT_CELLS = 12;
const MIN_SHARE = 0.01;

const app = await boot();
const prefs = await loadPrefs(PREFS, { grouping: 'isp' as string, network: '' });
let grouping: Grouping = (GROUPINGS as string[]).includes(prefs.grouping) ? (prefs.grouping as Grouping) : 'isp';
let network = ['', 'clearnet', 'tor', 'i2p'].includes(prefs.network) ? prefs.network : '';
let relays: Relay[] | null = null;

const save = () => savePrefs(PREFS, { grouping, network });
const groupPicker = segmented(
  GROUPINGS.map((g) => ({ value: g, label: g, title: `Group relays by ${g === 'asn' ? 'autonomous system' : g}` })),
  grouping,
  (next) => {
    grouping = next;
    save();
    render();
  },
  'Group by',
);
const netPicker = networkPicker(network, (next) => {
  network = next;
  save();
  render();
});
netPicker.el.classList.add('hide-tiny');
const counter = count();
counter.classList.add('hide-compact');
app.toolbar.append(groupPicker.el, netPicker.el, spacer(), counter);

const map = h('div', { class: 'map' });
const side = h('div', { class: 'side' });
const view = h('div', { class: 'rh', 'data-testid': 'hosting' }, map, side);

let layout = () => {};
new ResizeObserver(() => layout()).observe(map);

function render(): void {
  if (!relays) return;
  const inNetwork = network ? relays.filter((r) => r.network === network) : relays;
  const result = hosting(inNetwork, grouping);
  counter.textContent = `${result.groups.length} ${grouping === 'country' ? 'countries' : 'providers'} · ${result.known} relays${result.unknown ? ` · ${result.unknown} unplaced` : ''}`;
  if (!result.groups.length) {
    view.remove();
    app.status(`No ${network ? `${network} ` : ''}relays with ${grouping === 'country' ? 'a country' : `an ${grouping}`} reported.`);
    return;
  }
  app.status('');
  if (!view.isConnected) app.body.prepend(view);

  const band = concentration(result.hhi);
  const hhiTile = tile('concentration (hhi)', String(result.hhi), band.label, 'hhi');
  hhiTile.querySelector('.v')!.classList.add(band.level);
  const top = result.groups[0];
  const topTile = tile('top 1 / top 3 share', `${pct(result.top1, 1)} / ${pct(result.top3, 1)}`, labelOf(grouping, top), 'top');
  const halfTile = tile(`${grouping === 'country' ? 'countries' : 'providers'} holding 50%`, String(result.half), `of ${result.groups.length}`, 'half');
  topTile.classList.add('t-top');
  halfTile.classList.add('t-half');
  side.replaceChildren(
    hhiTile,
    topTile,
    halfTile,
    h('div', { class: 'hint muted' }, grouping === 'asn' ? 'cell click → relay-list (when the AS has one ISP)' : `cell click → relay-list?${grouping}=`),
  );

  const room = map.getBoundingClientRect().width < 460 ? COMPACT_CELLS : CELLS;
  let cellCount = result.groups.slice(0, room).filter((g, i) => i === 0 || g.share >= MIN_SHARE).length;
  if (result.groups.length - cellCount === 1) cellCount++; // one leftover gets its own cell
  const groups = result.groups.slice(0, cellCount);
  const rest = result.groups.slice(cellCount);
  const otherCount = rest.reduce((sum, g) => sum + g.count, 0);
  const values = [...groups.map((g) => g.count), ...(otherCount ? [otherCount] : [])];
  const tm = h('div', { class: 'tm', 'data-testid': 'treemap' });
  map.replaceChildren(tm);
  layout = () => {
    const box = tm.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const cells = treemap(values, box.width / box.height);
    tm.replaceChildren(
      ...cells.map((c) => {
        const group = groups[c.index];
        const style = `left:${c.x}%;top:${c.y}%;width:${c.w}%;height:${c.h}%`;
        if (!group) {
          return h('div', { class: 'cell other', style, title: `${rest.length} more: ${otherCount} relays` }, `+${rest.length} more`, h('b', {}, String(otherCount)));
        }
        const label = labelOf(grouping, group);
        const share = pct(group.count, result.known, 1);
        const params = linkParams(grouping, group);
        const title = `${label}: ${group.count} relays, ${share}`;
        const el = params
          ? link('relay-hosting', 'relay-list', params, label, { className: 'cell', title: `${title}. Open in relay-list` })
          : h('div', { class: 'cell lnk', title }, label);
        const mix = Math.max(12, 72 - c.index * 5);
        el.setAttribute('style', `${style};background:color-mix(in srgb, var(--primary) ${mix}%, var(--bg));color:var(${mix >= 50 ? '--bg' : '--fg'})`);
        el.dataset.key = group.key;
        el.append(h('b', {}, String(group.count)), h('span', { class: 'p' }, share));
        return el;
      }),
    );
  };
  layout();
}

onOpen('relay-hosting', ({ params }) => {
  if (params.network !== undefined && ['', 'clearnet', 'tor', 'i2p'].includes(params.network)) {
    network = params.network;
    netPicker.set(network);
    save();
    render();
  }
});

app.status('Reading monitor reports…');
try {
  const { items, incomplete } = await loadObservations();
  relays = foldRelays(items);
  render();
  if (incomplete && relays.length) counter.textContent += ' · partial';
} catch (error) {
  app.status(error instanceof NoOutbox ? error.message : `Could not read monitor data: ${String(error)}`, 'error');
}
app.ready();
