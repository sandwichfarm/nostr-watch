// NIP adoption: how many relays support each NIP, as sorted horizontal bars,
// by share of the network's relays or by count. A bar opens relay-list with
// that NIP (NAP-INTENT); the network and mode are remembered (NAP-STORAGE).

import { boot } from '../kit/app.ts';
import { hbars, type Bar } from '../kit/charts.ts';
import { loadObservations, NoOutbox } from '../kit/data.ts';
import { has } from '../kit/domains.ts';
import { h } from '../kit/dom.ts';
import { onOpen, openNapplet } from '../kit/links.ts';
import { foldRelays, NETWORKS, type Relay } from '../kit/nip66.ts';
import { loadPrefs, savePrefs } from '../kit/prefs.ts';
import { count, networkPicker, segmented, spacer } from '../kit/toolbar.ts';
import { adoption, nipLabel, onNetwork } from './src/adoption.ts';
import './src/styles.css';

type Mode = 'share' | 'count';
const PREFS = 'view';
const prefs = await loadPrefs(PREFS, { network: 'clearnet', mode: 'share' as string });
const validNetwork = (value: string) => value === '' || (NETWORKS as string[]).includes(value);
if (!validNetwork(prefs.network)) prefs.network = 'clearnet';
if (prefs.mode !== 'share' && prefs.mode !== 'count') prefs.mode = 'share';

const app = await boot();
const picker = networkPicker(prefs.network, (network) => {
  prefs.network = network;
  savePrefs(PREFS, prefs);
  render();
});
const modes = segmented<Mode>(
  [
    { value: 'share', label: 'share', title: 'Share of the network\'s relays' },
    { value: 'count', label: 'count', title: 'Number of relays' },
  ],
  prefs.mode as Mode,
  (mode) => {
    prefs.mode = mode;
    savePrefs(PREFS, prefs);
    render();
  },
  'Measure',
);
const seen = count();
seen.classList.add('hide-tiny');
app.toolbar.append(picker.el, modes.el, spacer(), seen);

const scroller = h('div', { class: 'na-scroll', 'data-testid': 'bars' });
const hint = h('div', { class: 'na-hint hide-compact hide-short' }, 'bar click → ', h('span', { class: 'lnk', 'data-link': 'relay-list' }, 'relay-list?nip=…'));
hint.hidden = !has('intent');
app.body.prepend(h('div', { class: 'na' }, scroller, hint));

onOpen('nip-adoption', ({ params }) => {
  if (params.network === undefined || !validNetwork(params.network)) return;
  prefs.network = params.network;
  picker.set(prefs.network);
  savePrefs(PREFS, prefs);
  render();
});

let relays: Relay[] | null = null;

function render(): void {
  if (!relays) return;
  const pool = onNetwork(relays, prefs.network);
  const rows = adoption(pool);
  seen.textContent = `${rows.length} NIPs seen`;
  scroller.replaceChildren();
  if (rows.length === 0) {
    app.status(`no NIPs reported${prefs.network ? ` on ${prefs.network}` : ''}`);
    return;
  }
  app.status('');
  const share = prefs.mode === 'share';
  const width = Math.max(120, scroller.clientWidth - 2);
  const tiny = width < 260;
  const columns = Math.max(1, Math.min(4, Math.floor(width / 420), Math.ceil(rows.length / 12)));
  const gap = 16;
  const columnWidth = Math.floor((width - gap * (columns - 1)) / columns);
  const bars: Bar[] = rows.map((row) => {
    const percent = Math.round(row.share * 100);
    const label = nipLabel(row.nip);
    return {
      label,
      value: share ? row.share * 100 : row.count,
      note: share ? (percent === 0 ? '<1%' : `${percent}%`) : String(row.count),
      title: `${label}: ${row.count} of ${pool.length} relays (${percent}%)${has('intent') ? ' — open the relays' : ''}`,
      onClick: has('intent') ? () => void openNapplet('nip-adoption', 'relay-list', { nip: row.nip, network: prefs.network }).catch(() => {}) : undefined,
    };
  });
  const max = Math.max(1, ...bars.map((b) => b.value));
  // 10px mono labels are ~6.1px a character; hbars cuts them at 16
  const labelWidth = Math.min(16, Math.max(...bars.map((b) => b.label.length))) * 6.1 + 8;
  const perColumn = Math.ceil(bars.length / columns);
  const grid = h('div', { class: 'na-cols', style: `grid-template-columns:repeat(${columns}, minmax(0, 1fr));column-gap:${gap}px` });
  for (let c = 0; c < columns; c++) {
    const chunk = bars.slice(c * perColumn, (c + 1) * perColumn);
    const svg = hbars(chunk, { width: columnWidth, max, labelWidth, rowHeight: tiny ? 16 : 18 });
    svg.style.width = `${columnWidth}px`;
    for (const g of svg.querySelectorAll<SVGGElement>('g[data-label]')) {
      const bar = chunk.find((b) => b.label === g.dataset.label);
      if (!bar?.onClick) continue;
      g.setAttribute('tabindex', '0');
      g.setAttribute('role', 'link');
      g.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          bar.onClick!();
        }
      });
    }
    grid.append(svg);
  }
  scroller.append(grid);
}

let lastWidth = 0;
new ResizeObserver(() => {
  if (scroller.clientWidth === lastWidth) return;
  lastWidth = scroller.clientWidth;
  requestAnimationFrame(render);
}).observe(scroller);

app.status('reading monitor reports…');
try {
  const { items } = await loadObservations();
  relays = foldRelays(items);
  render();
} catch (error) {
  app.status(error instanceof NoOutbox ? error.message : `Could not read monitor data: ${String(error)}`, 'error');
}
app.ready();
