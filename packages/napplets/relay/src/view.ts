// Drawing one relay: tiles, facts, RTT per monitor, the RTT series, a mini map.

import { sparkline } from '../../kit/charts.ts';
import { h, s } from '../../kit/dom.ts';
import { npubOf, who } from '../../kit/identity.ts';
import { decodeGeohash, REGIONS, WORLD_LINES } from '../../kit/geo.ts';
import { ago, softwareName, type Monitor, type Relay } from '../../kit/nip66.ts';
import { limitations, REGION_COLORS, rttPerMonitor, UNKNOWN_COLOR, type Series } from './vitals.ts';

const ms = (v: number | null) => (v === null ? '—' : `${v}ms`);
const pills = (items: string[]) => (items.length ? items.map((x) => h('span', { class: 'pill' }, x)) : [h('span', { class: 'muted' }, '—')]);

function tileOf(label: string, value: string, testid: string): HTMLElement {
  return h('div', { class: 'tile', 'data-testid': testid }, h('div', { class: 'k' }, label), h('div', { class: 'v' }, value));
}

/** A small equirectangular map with the relay's place. */
function miniMap(geohash: string | null): SVGSVGElement | null {
  const at = decodeGeohash(geohash);
  if (!at) return null;
  const x = (lon: number) => lon + 180;
  const y = (lat: number) => 90 - lat;
  const svg = s('svg', { class: 'chart mini-map', viewBox: '0 5 360 145', preserveAspectRatio: 'xMidYMid meet', role: 'img', 'aria-label': 'location' });
  for (const line of WORLD_LINES) {
    if (line.length < 8) continue;
    const pts = line.filter((_, i) => i % 3 === 0).map(([lon, lat]) => `${x(lon).toFixed(1)},${y(lat).toFixed(1)}`).join(' ');
    svg.append(s('polyline', { points: pts, fill: 'none', stroke: 'var(--border)', 'stroke-width': 0.6 }));
  }
  svg.append(s('circle', { cx: x(at[0]), cy: y(at[1]), r: 7, fill: 'none', stroke: 'var(--primary)', opacity: 0.5 }), s('circle', { cx: x(at[0]), cy: y(at[1]), r: 3, fill: 'var(--primary)' }));
  return svg;
}

export function vitals(relay: Relay, monitors: Monitor[], series: Series): HTMLElement {
  const o = relay.latest;
  const info = relay.observations.find((x) => x.info)?.info ?? null;
  const nips = [...new Set(relay.observations.flatMap((x) => x.nips))].sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
  const software = softwareName(o.software ?? info?.software ?? null);
  const version = o.version ?? info?.version ?? null;

  const facts = h('dl', { class: 'kv', 'data-testid': 'facts', 'data-napplet-select': 'text' });
  const fact = (k: string, ...v: (Node | string | null)[]) => facts.append(h('dt', {}, k), h('dd', {}, ...v));
  if (info?.name) fact('name', info.name);
  fact('software', software ?? '—', version ? h('span', { class: 'muted' }, ` ${version}`) : null);
  fact('host', o.isp ?? '—', o.as ? h('span', { class: 'muted' }, ` ${o.as.split(' ')[0]}`) : null);
  fact('where', o.country ?? '—', o.geohash ? h('span', { class: 'muted' }, ` ${o.geohash}`) : null);
  fact('network', relay.network);
  if (o.operator) fact('operator', h('span', { title: o.operator }, `${o.operator.slice(0, 12)}…`));
  fact('requires', ...pills(o.requires));
  const nipsDd = h('dd', { class: 'wrap', 'data-testid': 'nips' }, ...pills(nips));
  facts.append(h('dt', {}, 'nips'), nipsDd);
  fact('seen', `${ago(relay.seen)} ago`);

  const left = h('div', { class: 'col' }, h('div', { class: 'tiles' }, tileOf('open', ms(relay.open), 'open'), tileOf('read', ms(relay.read), 'read'), tileOf('write', ms(relay.write), 'write'), tileOf('nips', String(nips.length), 'nip-count')), h('div', { class: 'pad' }, facts));

  if (info && (info.description || info.contact || info.limitation)) {
    const nip11 = h('div', { class: 'pad hide-short', 'data-testid': 'nip11' }, h('div', { class: 'sec' }, 'nip-11'));
    if (info.description) nip11.append(h('p', { class: 'desc', 'data-napplet-select': 'text' }, info.description));
    const dl = h('dl', { class: 'kv', 'data-napplet-select': 'text' });
    if (info.contact) dl.append(h('dt', {}, 'contact'), h('dd', {}, info.contact));
    const limits = limitations(info.limitation);
    if (limits.length) dl.append(h('dt', {}, 'limits'), h('dd', { class: 'wrap' }, ...pills(limits)));
    nip11.append(dl);
    left.append(nip11);
  }

  const rows = rttPerMonitor(relay, monitors);
  const seen = new Set(rows.map((r) => r.region));
  const legend = h('div', { class: 'legend' }, ...REGIONS.filter((r) => seen.has(r)).map((r) => h('span', {}, h('i', { style: `background:${REGION_COLORS[r]}` }), r)), seen.has(null) ? h('span', {}, h('i', { style: `background:${UNKNOWN_COLOR}` }), 'no geo') : null);
  // HTML rows, not the kit's SVG bars: the labels stay legible at every frame width
  const max = Math.max(1, ...rows.map((r) => r.open ?? 0));
  const bars = h('div', { class: 'rtt-bars', 'data-testid': 'per-monitor' }, ...rows.map((r) =>
    h('div', { class: 'rtt-row', 'data-monitor': r.monitor, title: `${npubOf(r.monitor)}${r.region ? ` (${r.region})` : ''}: ${ms(r.open)}, ${ago(r.seen)} ago` },
      h('span', { class: 'k' }, who(r.monitor)),
      h('span', { class: 'track' }, h('i', { style: `width:${r.open === null ? 0 : Math.max(1, (r.open / max) * 100)}%;background:${r.region ? REGION_COLORS[r.region] : UNKNOWN_COLOR}` })),
      h('span', { class: 'v' }, ms(r.open)))));

  const spark = h('div', { 'data-testid': 'series', 'data-source': series.source });
  if (series.values.length) {
    const lo = Math.min(...series.values);
    const hi = Math.max(...series.values);
    spark.append(sparkline(series.values, { height: 48 }), h('div', { class: 'muted small' }, `${series.values.length} ${series.source === 'deltas' ? 'deltas' : 'reports'} over ${ago(series.from!, series.to!)} · ${lo}–${hi}ms`));
  } else spark.append(h('div', { class: 'muted small' }, 'not enough reports for a series'));

  const right = h(
    'div',
    { class: 'col pad' },
    h('div', { class: 'sec' }, `open rtt per monitor`),
    legend,
    bars,
    h('div', { class: 'sec gap' }, series.source === 'deltas' ? 'open rtt, deltas (1066)' : 'open rtt, reports'),
    spark,
  );
  const map = miniMap(o.geohash);
  const place = map ? h('div', { class: 'col pad place hide-short' }, h('div', { class: 'sec' }, `location · ${o.country ?? o.geohash}`), h('div', { 'data-testid': 'map' }, map)) : null;
  return h('div', { class: 'vitals', 'data-testid': 'vitals' }, left, right, place);
}
